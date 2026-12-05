"""Preference interview (POST /chat). Stateless: the client sends the whole conversation each turn."""
import json

from typing import Literal

from pydantic import BaseModel

from . import config, llm
from .schemas import ChatRequest, ChatResponse, Profile

# fields that must be known before we can plan; `done` is decided here, not by the model
REQUIRED = ("people", "budget_ft", "meals", "allergies", "cook_minutes")
# questions that usually have several answers ("nuts and lactose"): the apps' chips send one tap = one answer,
# so these get no chips and the user types the list
MULTI_ANSWER = {"allergies", "diet", "likes"}
Field = Literal["people", "budget_ft", "meals", "allergies", "diet", "likes", "cook_minutes"]


class LlmProfile(BaseModel):
    budget_ft: int | None
    people: int | None
    meals: list[str] | None
    allergies: list[str] | None
    diet: str | None
    likes: list[str] | None
    cook_minutes: int | None


class LlmTurn(BaseModel):
    reply: str
    asking: Field | None           # which field the reply asks about; null when it asks nothing
    quick_replies: list[str]
    profile: LlmProfile


SYSTEM = """You are DoorBell 🔔, a friendly grocery assistant. You chat with the user to learn their preferences
for a weekly meal plan; DoorBell then buys the groceries on Wolt Market in Budapest and fills their cart.

Fields to learn (the `profile` you return):
- people: number of people to cook for
- budget_ft: weekly grocery budget in Hungarian forint (e.g. "25k" = 25000; "100 euro" ≈ 39000)
- meals: which meals to plan, from "breakfast", "lunch", "dinner"
- allergies: list in English lowercase, e.g. ["nuts", "lactose"]; [] if the user has none
- diet: "any", "vegetarian", "vegan", "high-protein", ... ("any" if nothing special)
- likes: foods or cuisines they enjoy (may be [])
- cook_minutes: how long they can cook on a weekday, in minutes

How to talk:
- Ask ONE short question at a time, about the next unknown field. Be warm and brief (1-2 sentences).
- `asking`: the field your question is about (null when you don't ask anything).
- `quick_replies`: 2-4 short tap answers for your question (e.g. "2 people", "25 000 Ft"); [] when not asking.
  A tap sends exactly one answer, so for allergies/diet and likes return [] and instead ask the user to list
  everything that applies (e.g. "nuts, lactose" or "none").
- Return the full `profile` every turn: fields already known (from the saved profile or the conversation)
  plus what the user just said. Use null only for what is still unknown. Never invent values.
- If the user changes something ("make it cheaper", "no fish"), update the field.
- When every field is known, don't ask anything: reply with a one-sentence summary and say you'll plan the week.
"""


def _missing(p: Profile) -> list[str]:
    return [k for k in REQUIRED if getattr(p, k) is None]


def reply(req: ChatRequest) -> ChatResponse:
    saved = req.profile or Profile()
    user_turns = [m for m in req.messages if m.role == "user"]

    # Returning user with a complete saved profile and nothing said yet: no LLM call needed.
    if not user_turns and not _missing(saved):
        return ChatResponse(reply="Welcome back! Same as usual this week?",
                            quick_replies=["Yes, same as usual", "Change something"],
                            profile=saved, done=True)

    known = json.dumps(saved.model_dump(exclude_none=True), ensure_ascii=False)
    system = SYSTEM + f"\nSaved profile (already known, don't ask again unless the user changes it): {known}"
    messages = [{"role": m.role, "content": m.content} for m in req.messages if m.content.strip()]
    if not messages or messages[0]["role"] != "user":       # the API needs a user turn first
        messages.insert(0, {"role": "user", "content": "Hi!"})

    turn = llm.parse(system=system, messages=messages, output=LlmTurn, effort=config.CHAT_EFFORT, max_tokens=4000)

    merged = saved.model_dump(exclude_none=True) | turn.profile.model_dump(exclude_none=True)
    profile = Profile(**merged)
    if profile.diet is None and profile.allergies is not None:
        profile.diet = "any"
    done = not _missing(profile)
    no_chips = done or turn.asking in MULTI_ANSWER     # enforced here, not left to the prompt
    return ChatResponse(reply=turn.reply, quick_replies=[] if no_chips else turn.quick_replies,
                        profile=profile, done=done)
