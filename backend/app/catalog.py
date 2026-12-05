"""The Wolt Market catalog (data/wolt_market_catalog.json), loaded once."""
import json
from functools import lru_cache

from . import config


@lru_cache(maxsize=1)
def products() -> dict[str, dict]:
    with open(config.CATALOG_PATH, encoding="utf-8") as f:
        return {p["id"]: p for p in json.load(f)["products"]}


def get(product_id: str) -> dict | None:
    return products().get(product_id)


def search(category: str | None = None, q: str | None = None) -> list[dict]:
    out = products().values()
    if category:
        out = [p for p in out if p.get("category") == category]
    if q:
        ql = q.lower()
        out = [p for p in out if ql in p["name"].lower()]
    return list(out)


@lru_cache(maxsize=1)
def prompt_text() -> str:
    """One compact line per available product, for the model's system prompt.
    Stable order (by category, then id) so the cached prompt prefix never changes."""
    rows = sorted((p for p in products().values() if p.get("available") and p.get("price_ft")),
                  key=lambda p: (p.get("category") or "", p["id"]))
    lines = ["id | name | pack price Ft | pack size | category"]
    for p in rows:
        lines.append(f'{p["id"]} | {p["name"]} | {round(p["price_ft"])} | {p.get("unit_info") or "?"} | {p.get("category")}')
    return "\n".join(lines)
