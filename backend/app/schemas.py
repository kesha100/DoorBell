"""API models. They follow the contract at the top of frontend/api.js.

Models the frontend sends back to us (Profile, Plan, Basket...) accept extra fields,
so a client that adds something never gets a 422."""
from pydantic import BaseModel, ConfigDict, Field


class Loose(BaseModel):
    model_config = ConfigDict(extra="allow")


# ── preferences ──
class Profile(Loose):
    budget_ft: int | None = None
    people: int | None = None
    meals: list[str] | None = None          # e.g. ["dinner"]
    allergies: list[str] | None = None
    diet: str | None = None
    likes: list[str] | None = None
    cook_minutes: int | None = None


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = []
    profile: Profile | None = None


class ChatResponse(BaseModel):
    reply: str
    quick_replies: list[str] = []
    profile: Profile
    done: bool


# ── plan ──
class Ingredient(Loose):
    name: str
    qty: float
    unit: str


class ShoppingLine(Loose):
    product_id: str
    qty: int                                 # number of packs to buy
    ingredient: str | None = None            # plan ingredient(s) it covers


class DayPlan(Loose):
    day: str
    meal: str
    servings: int
    ingredients: list[Ingredient]
    price_per_portion_ft: float
    cook_minutes: int


class Plan(Loose):
    days: list[DayPlan]
    # Extra field, not in the contract: the products Claude picked for the whole week.
    # The frontend sends the plan back unchanged, so /basket can price it without another LLM call.
    shopping: list[ShoppingLine] = []
    notices: list[str] = []


class PlanRequest(BaseModel):
    profile: Profile


class SwapRequest(BaseModel):
    profile: Profile
    plan: Plan
    day: str


class BasketRequest(BaseModel):
    profile: Profile
    plan: Plan


class BasketItem(Loose):
    product_id: str
    name: str
    qty: int
    price_ft: int
    line_total_ft: int
    url: str
    image: str | None = None
    ingredient: str | None = None


class Checks(BaseModel):
    under_budget: bool
    allergens_ok: bool
    min_order_ok: bool


class Basket(Loose):
    items: list[BasketItem]
    total_ft: int
    budget_ft: int
    saved_ft: int
    checks: Checks
    notices: list[str] = []


# ── cart bot ──
class ApproveRequest(BaseModel):
    basket: Basket
    plan: Plan | None = None
    address: str | None = None


class ApproveResponse(BaseModel):
    job_id: str


class JobStatus(BaseModel):
    lines: list[str]
    done: bool
    checkout_url: str | None = None
    total_ft: int | None = None
    error: str | None = None
    skipped: list[str] = []         # products the bot couldn't add (no longer on Wolt); total_ft excludes them
    receipt_total_ft: int | None = None     # what the receipt said; total_ft is Wolt's own cart total
    changes: list[str] = []         # Wolt's cart vs the receipt: price changes, short quantities


# ── account ──
class Address(Loose):
    id: str
    label: str = ""
    line: str = ""
    note: str = ""
    default: bool = False


class User(Loose):
    name: str = ""
    email: str = ""
    phone: str = ""
    addresses: list[Address] = []
    prefs: Profile = Field(default_factory=Profile)
    monthly_budget_ft: int = 100000
    dislikes: list[str] = []
    cuisines: list[str] = []
    wolt_connected: bool = False
    notify: str = "Friday 18:00"


class SaveUserRequest(BaseModel):
    user: User
