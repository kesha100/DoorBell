"""Price a plan's shopping list with catalog prices. Pure code, no LLM: the numbers the user sees
always come from data/wolt_market_catalog.json, never from the model's arithmetic."""
from . import allergens, catalog, config
from .schemas import Basket, BasketItem, Checks, Plan, Profile, ShoppingLine

DEFAULT_BUDGET_FT = 25000


def merge_lines(lines: list[ShoppingLine]) -> list[ShoppingLine]:
    """Same product twice -> one line with the quantities added (order of first appearance kept)."""
    merged: dict[str, ShoppingLine] = {}
    for ln in lines:
        if ln.product_id in merged:
            m = merged[ln.product_id]
            m.qty += ln.qty
            if ln.ingredient and ln.ingredient not in (m.ingredient or ""):
                m.ingredient = f"{m.ingredient}, {ln.ingredient}" if m.ingredient else ln.ingredient
        else:
            merged[ln.product_id] = ln.model_copy()
    return list(merged.values())


def price(profile: Profile, plan: Plan) -> Basket:
    items: list[BasketItem] = []
    notices: list[str] = list(plan.notices)
    allergens_ok = True
    for ln in merge_lines(plan.shopping):
        p = catalog.get(ln.product_id)
        if p is None:
            notices.append(f"Skipped unknown product id {ln.product_id}.")
            continue
        if not p.get("available"):
            notices.append(f"{p['name']} is not available on Wolt right now, left out.")
            continue
        qty = max(1, int(ln.qty))
        unit_price = round(p["price_ft"])
        bad = allergens.problems(p, profile)
        if bad:
            allergens_ok = False
            notices.append(f"Check: {p['name']} may conflict with {', '.join(sorted(set(bad)))}.")
        items.append(BasketItem(product_id=p["id"], name=p["name"], qty=qty, price_ft=unit_price,
                                line_total_ft=unit_price * qty, url=p["url"], image=p.get("image"),
                                ingredient=ln.ingredient))
    total = sum(i.line_total_ft for i in items)
    budget = profile.budget_ft or DEFAULT_BUDGET_FT
    return Basket(items=items, total_ft=total, budget_ft=budget, saved_ft=max(0, budget - total),
                  checks=Checks(under_budget=total <= budget, allergens_ok=allergens_ok,
                                min_order_ok=total >= config.MIN_ORDER_FT),
                  notices=notices)
