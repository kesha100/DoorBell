"""SQLite storage for the single demo user: profile + order history (JSON documents)."""
import json
import sqlite3
import threading
from datetime import date, datetime, timedelta

from . import config
from .schemas import Address, Profile, User

_lock = threading.Lock()
_conn: sqlite3.Connection | None = None

DEMO_USER = User(
    name="Anna", email="anna@example.com",
    addresses=[Address(id="a1", label="Home", line="Lehel utca 1, 1134 Budapest", note="", default=True)],
    prefs=Profile(people=2, budget_ft=25000, meals=["dinner"], allergies=[], diet="any",
                  likes=["chicken", "hungarian"], cook_minutes=30),
    monthly_budget_ft=100000, cuisines=["Hungarian", "Italian"], wolt_connected=False,
)


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
        _conn.executescript("""
            CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS history (
                id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
        """)
    return _conn


def close() -> None:
    global _conn
    if _conn is not None:
        _conn.close()
        _conn = None


# ── user ──
def get_user() -> User:
    with _lock:
        row = conn().execute("SELECT value FROM kv WHERE key='user'").fetchone()
    return User.model_validate_json(row[0]) if row else DEMO_USER


def put_user(user: User) -> User:
    with _lock, conn():
        conn().execute("INSERT OR REPLACE INTO kv(key, value) VALUES('user', ?)", (user.model_dump_json(),))
    return user


# ── history ──
def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def add_history(entry_id: str, basket: dict, plan: dict | None, address: str | None, status: str) -> dict:
    start = monday_of(date.today())
    doc = {
        "id": entry_id,
        "week_start": start.isoformat(), "week_end": (start + timedelta(days=6)).isoformat(),
        "meals": [{"day": d["day"], "meal": d["meal"]} for d in (plan or {}).get("days", [])],
        "plan": plan,
        "items": [{k: it.get(k) for k in ("product_id", "name", "qty", "price_ft", "line_total_ft", "image", "url")}
                  for it in basket["items"]],
        "total_ft": basket["total_ft"], "budget_ft": basket["budget_ft"], "saved_ft": basket["saved_ft"],
        "status": status, "address": address,
    }
    with _lock, conn():
        conn().execute("INSERT OR REPLACE INTO history(id, created_at, doc) VALUES(?,?,?)",
                       (entry_id, datetime.now().isoformat(), json.dumps(doc, ensure_ascii=False)))
    return doc


def set_history_status(entry_id: str, status: str) -> None:
    with _lock, conn():
        row = conn().execute("SELECT doc FROM history WHERE id=?", (entry_id,)).fetchone()
        if row:
            doc = json.loads(row[0]) | {"status": status}
            conn().execute("UPDATE history SET doc=? WHERE id=?", (json.dumps(doc, ensure_ascii=False), entry_id))


def apply_wolt_cart(entry_id: str, actual: dict[str, tuple[int, float, float]], dropped: set[str],
                    total_ft: int) -> None:
    """Save what really went into Wolt's cart, which is what the user pays: Wolt's quantities and prices
    (actual: id -> (qty, unit, line)) and total; products no longer on Wolt (dropped) leave the order and the
    plan's shopping list, so My Bags is right and "repeat" doesn't pick them again. The shopping list keeps the
    ordered quantities: a quantity that fell short is the bot's problem, not the plan's."""
    with _lock, conn():
        row = conn().execute("SELECT doc FROM history WHERE id=?", (entry_id,)).fetchone()
        if not row:
            return
        doc = json.loads(row[0])
        items = []
        for it in doc["items"]:
            if it["product_id"] in dropped:
                continue
            if it["product_id"] in actual:
                qty, unit, line = actual[it["product_id"]]
                it |= {"qty": qty, "price_ft": round(unit) or it["price_ft"], "line_total_ft": round(line)}
            items.append(it)
        doc["items"] = items
        doc["total_ft"] = total_ft
        doc["saved_ft"] = (doc.get("budget_ft") or 0) - total_ft
        if dropped and (doc.get("plan") or {}).get("shopping"):
            doc["plan"]["shopping"] = [s for s in doc["plan"]["shopping"] if s.get("product_id") not in dropped]
        conn().execute("UPDATE history SET doc=? WHERE id=?", (json.dumps(doc, ensure_ascii=False), entry_id))


def history() -> list[dict]:
    """Newest first."""
    with _lock:
        rows = conn().execute("SELECT doc FROM history ORDER BY created_at DESC").fetchall()
    return [json.loads(r[0]) for r in rows]


def summary() -> dict:
    h = [e for e in history() if e.get("status") != "failed"]
    last6 = list(reversed(h[:6]))
    cutoff = (date.today() - timedelta(days=30)).isoformat()
    month = [e for e in h if e["week_end"] >= cutoff]
    spent = lambda xs: sum(e["total_ft"] for e in xs)   # noqa: E731
    meals = sum(len(e["meals"]) or 7 for e in h)
    return {
        "weeks": [{"week_start": e["week_start"], "spent_ft": e["total_ft"], "budget_ft": e["budget_ft"]} for e in last6],
        "last_30_days": {"spent_ft": spent(month), "orders": len(month), "budget_ft": get_user().monthly_budget_ft},
        "avg_per_meal_ft": round(spent(h) / meals) if meals else 0,
        "saved_total_ft": sum(e["saved_ft"] for e in h),
        "orders_total": len(h),
    }
