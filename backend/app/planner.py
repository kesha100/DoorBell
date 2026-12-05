"""Weekly meal plan with Claude: recipes plus the exact Wolt products (and pack counts) to buy.

Flow: ask Claude -> check product ids, budget, allergens in code -> if something is wrong,
ask once more with the problems listed -> return whatever is best, with notices."""
import json

from pydantic import BaseModel

from . import basket, catalog, config, llm
from .schemas import DayPlan, Ingredient, Plan, Profile, ShoppingLine


# ── what Claude must return (strict models: no extra fields) ──
class LlmIngredient(BaseModel):
    name: str
    qty: float
    unit: str


class LlmDay(BaseModel):
    day: str
    meal: str
    servings: int
    ingredients: list[LlmIngredient]
    price_per_portion_ft: float
    cook_minutes: int


class LlmShopping(BaseModel):
    product_id: str
    qty: int
    ingredient: str


class LlmPlan(BaseModel):
    days: list[LlmDay]
    shopping: list[LlmShopping]
    notes: list[str]


class LlmSwap(BaseModel):
    day: LlmDay
    shopping: list[LlmShopping]
    notes: list[str]


RULES = """You are DoorBell's meal planner. You plan home-cooked meals for one week in Budapest and pick the
groceries from the Wolt Market Lehel catalog below. Prices are in Hungarian forint (Ft).

Rules:
- Plan the requested meals for each day Mon..Sun. One entry in `days` per day; if several meals per day are
  requested, name them all in `meal` ("Breakfast: ... / Dinner: ..."), with the combined ingredients.
- `servings` = number of people. Ingredient quantities are for all servings of that day.
- Reuse ingredients across the week so little is wasted (one bag of rice, one pack of eggs...).
- Every product in `shopping` MUST be an `id` from the catalog, copied exactly. Never invent ids.
- `shopping.qty` is the number of packs to buy for the whole week, using the pack size column.
  `shopping.ingredient` says which plan ingredient(s) the product covers.
- Assume a basic pantry: salt, pepper, oil, sugar, paprika powder, water. Don't buy those.
- The sum of (pack price x qty) over `shopping` MUST NOT exceed the weekly budget. Aim for 80-95% of it.
  It must also be at least 4,500 Ft (Wolt's minimum order).
- Strictly respect allergies and diet: never pick a product that contains an allergen the user listed.
- Respect the cooking time limit for weekday meals; weekends may be a bit longer.
- `price_per_portion_ft` is your estimate of that day's ingredient cost per person.
- `notes`: 0-3 short, user-facing sentences about choices that save money or avoid allergens.
- Write meal names and notes in English; ingredient names in English.

Catalog:
"""


def _system() -> list[dict]:
    # The catalog is ~10k tokens and identical on every call -> cache it.
    return [{"type": "text", "text": RULES + catalog.prompt_text(), "cache_control": {"type": "ephemeral"}}]


def _profile_text(profile: Profile) -> str:
    p = profile.model_dump(exclude_none=True)
    p.setdefault("people", 2)
    p.setdefault("budget_ft", basket.DEFAULT_BUDGET_FT)
    p.setdefault("meals", ["dinner"])
    return json.dumps(p, ensure_ascii=False)


def _problems(profile: Profile, plan: Plan) -> list[str]:
    """What's wrong with a plan, phrased as feedback for Claude (empty = good)."""
    out = []
    unknown = [ln.product_id for ln in plan.shopping if catalog.get(ln.product_id) is None]
    if unknown:
        out.append(f"These product ids are not in the catalog: {', '.join(unknown)}. Use only catalog ids.")
    b = basket.price(profile, plan)
    if not b.checks.under_budget:
        out.append(f"The shopping list costs {b.total_ft} Ft, over the {b.budget_ft} Ft budget. "
                   f"Use cheaper products/recipes or fewer packs.")
    if not b.checks.min_order_ok:
        out.append(f"The shopping list costs only {b.total_ft} Ft, below the 4500 Ft minimum order.")
    if not b.checks.allergens_ok:
        out.extend(n for n in b.notices if n.startswith("Check:"))
    days = [d.day for d in plan.days]
    if days != config.DAYS:
        out.append(f"`days` must be exactly Mon..Sun in order, got {days}.")
    return out


def _to_plan(days: list[LlmDay], shopping: list[LlmShopping], notes: list[str]) -> Plan:
    return Plan(
        days=[DayPlan(day=d.day, meal=d.meal, servings=d.servings, cook_minutes=d.cook_minutes,
                      price_per_portion_ft=round(d.price_per_portion_ft),
                      ingredients=[Ingredient(**i.model_dump()) for i in d.ingredients]) for d in days],
        shopping=basket.merge_lines([ShoppingLine(**s.model_dump()) for s in shopping if s.qty > 0]),
        notices=notes,
    )


def _calibrate_portion_prices(profile: Profile, plan: Plan) -> Plan:
    """Scale Claude's per-portion estimates so they add up to the real basket total."""
    total = basket.price(profile, plan).total_ft
    est = sum(d.price_per_portion_ft * max(1, d.servings) for d in plan.days)
    if total and est:
        k = total / est
        for d in plan.days:
            d.price_per_portion_ft = round(d.price_per_portion_ft * k)
    return plan


def _drop_unknown(plan: Plan) -> Plan:
    plan.shopping = [ln for ln in plan.shopping if catalog.get(ln.product_id) is not None]
    return plan


def make_plan(profile: Profile) -> Plan:
    messages = [{"role": "user", "content": f"Plan my week.\nMy preferences: {_profile_text(profile)}"}]
    result = llm.parse(system=_system(), messages=messages, output=LlmPlan, effort=config.PLAN_EFFORT)
    plan = _to_plan(result.days, result.shopping, result.notes)
    problems = _problems(profile, plan)
    if problems:   # one repair round
        messages += [{"role": "assistant", "content": result.model_dump_json()},
                     {"role": "user", "content": "Fix these problems and return the whole corrected plan:\n- "
                                                 + "\n- ".join(problems)}]
        result = llm.parse(system=_system(), messages=messages, output=LlmPlan, effort=config.PLAN_EFFORT)
        plan = _to_plan(result.days, result.shopping, result.notes)
    return _calibrate_portion_prices(profile, _drop_unknown(plan))


def swap_day(profile: Profile, plan: Plan, day: str) -> Plan:
    if day not in [d.day for d in plan.days]:
        raise ValueError(f"day {day!r} is not in the plan")
    current = {"days": [d.model_dump(include={"day", "meal", "servings", "ingredients"}) for d in plan.days],
               "shopping": [s.model_dump(include={"product_id", "qty", "ingredient"}) for s in plan.shopping]}
    messages = [{"role": "user", "content":
                 f"My preferences: {_profile_text(profile)}\n"
                 f"Current plan: {json.dumps(current, ensure_ascii=False)}\n\n"
                 f"Replace the meal on {day} with a different one (not already in the plan). "
                 f"Return the new {day} entry and the complete updated shopping list for the whole week: "
                 f"remove what only the old {day} meal needed, add what the new one needs. Same budget rules."}]
    result = llm.parse(system=_system(), messages=messages, output=LlmSwap, effort=config.PLAN_EFFORT)
    new_day = result.day.model_copy(update={"day": day})
    days = [new_day if d.day == day else LlmDay(**d.model_dump(include=set(LlmDay.model_fields)))
            for d in plan.days]
    new_plan = _to_plan(days, result.shopping, result.notes)
    return _calibrate_portion_prices(profile, _drop_unknown(new_plan))


def shopping_for(profile: Profile, plan: Plan) -> Plan:
    """A plan without `shopping` (e.g. made by the frontend mock): let Claude pick the products."""
    days = [LlmDay(**d.model_dump(include=set(LlmDay.model_fields))) for d in plan.days]
    messages = [{"role": "user", "content":
                 f"My preferences: {_profile_text(profile)}\n"
                 f"Here is my plan: {json.dumps([d.model_dump() for d in days], ensure_ascii=False)}\n\n"
                 "Keep the days exactly as they are and build the shopping list for them."}]
    result = llm.parse(system=_system(), messages=messages, output=LlmPlan, effort=config.PLAN_EFFORT)
    return _drop_unknown(_to_plan(days, result.shopping, result.notes))
