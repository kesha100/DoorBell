"""
Wolt venue catalog reader (no login needed).

How it works
  1. Opens the venue page in a real Chromium (persistent profile bot/bot-profile).
  2. Reads the category tree from the JSON the page embeds in
     <script type="application/json" class="query-state"> (React Query state,
     query key ["venue-assortment","category-listing",...]).
  3. For each chosen subcategory it calls the same JSON endpoint the site uses:
       https://consumer-api.wolt.com/consumer-api/consumer-assortment/v1/venues/slug/<venue>/assortment/categories/slug/<subcat>?language=hu
     following metadata.next_page_token for pagination (50 items/page).
     Calls go through the browser context (page.request) so cookies/headers match.
  4. Prices in the API are in fillér (1/100 Ft) -> divided by 100.

Usage
  python wolt_catalog.py                                  # default venue + default categories
  python wolt_catalog.py --venue spar-xyz --cats tej-tejtermek-tojas-116,hus-hal-151
  python wolt_catalog.py --list-categories                # just print the category slugs
  python wolt_catalog.py --headless --max-per-sub 30 --out catalog.json
"""
import argparse, json, re, sys, time, unicodedata
from playwright.sync_api import sync_playwright
from pathlib import Path

HERE = Path(__file__).resolve().parent            # .../DoorBell/bot
DATA = HERE.parent / "data"                         # .../DoorBell/data
PROFILE = str(HERE / "bot-profile")                 # persistent Chromium profile (gitignored)

BASE = "https://wolt.com/hu/hun/budapest/venue/{venue}"
API = ("https://consumer-api.wolt.com/consumer-api/consumer-assortment/v1/venues/slug/"
       "{venue}/assortment/categories/slug/{sub}?language=hu")
DEFAULT_CATS = ["tej-tejtermek-tojas-116", "hus-hal-151", "pekaru-99",
                "zoldseg-76", "teszta-rizs-huvelyes-302"]
# Headers the wolt.com web client sends. Without them the API returns a reduced list
# (e.g. 20 instead of 38 milk items) and no discount (original_price) data.
API_HEADERS = {"accept": "application/json, text/plain, */*", "accept-language": "hu-HU",
               "app-language": "hu", "platform": "Web", "client-version": "1.16.164",
               "clientversionnumber": "1.16.164", "app-currency-format": "MTIzNCw1NsKgwqQ=",
               "origin": "https://wolt.com", "referer": "https://wolt.com/"}
UNIT_HU = {"kilogram": "kg", "liter": "l", "litre": "l", "piece": "db", "gram": "g", "millilitre": "ml"}


def slugify(name):
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def ft(v):
    """fillér -> Ft; keeps decimals for discounted prices like 622.30 Ft."""
    if v is None:
        return None
    return v // 100 if v % 100 == 0 else round(v / 100, 2)


def read_category_tree(page):
    raw = page.locator("script.query-state").first.text_content()
    for q in json.loads(raw)["queries"]:
        if q["queryKey"][:2] == ["venue-assortment", "category-listing"]:
            return q["state"]["data"]["categories"]
    raise RuntimeError("category-listing not found in query-state JSON")


def normalize(it, venue, cat, sub):
    up = it.get("unit_price") or {}
    unit = UNIT_HU.get(up.get("unit"), up.get("unit"))
    return {
        "id": it["id"],
        "name": it["name"],
        "price_ft": ft(it.get("price")),
        "original_price_ft": ft(it.get("original_price")),   # set when discounted
        "unit_info": it.get("unit_info"),                     # e.g. "330 g"
        "unit_price_ft": ft(up.get("price")),
        "unit_price_per": f"{up.get('base', 1)} {unit}" if unit else None,  # e.g. "1 kg"
        "category": cat, "subcategory": sub,
        "barcode": it.get("barcode_gtin"),
        "image": (it.get("images") or [{}])[0].get("url"),
        "available": it.get("disabled_info") is None,
        "url": f"{BASE.format(venue=venue)}/{slugify(it['name'])}-itemid-{it['id']}",
    }


def fetch_sub(page, venue, sub_slug, max_items, delay):
    items, token = [], None
    while True:
        url = API.format(venue=venue, sub=sub_slug)
        if token:
            url += "&page_token=" + token
        r = page.request.get(url, headers=API_HEADERS)
        if r.status != 200:
            print(f"   ! HTTP {r.status} for {sub_slug}", file=sys.stderr)
            break
        d = r.json()
        items += d.get("items", [])
        token = (d.get("metadata") or {}).get("next_page_token")
        if not token or len(items) >= max_items:
            break
        time.sleep(delay)
    return items[:max_items]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--venue", default="wolt-market-lehel")
    ap.add_argument("--cats", default=",".join(DEFAULT_CATS), help="top-level category slugs, comma sep, or 'all'")
    ap.add_argument("--max-per-sub", type=int, default=20)
    ap.add_argument("--delay", type=float, default=0.7, help="seconds between API calls")
    ap.add_argument("--out", default=str(DATA / "wolt_market_catalog.json"))
    ap.add_argument("--headless", action="store_true")
    ap.add_argument("--list-categories", action="store_true")
    a = ap.parse_args()

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(PROFILE, headless=a.headless, locale="hu-HU",
                                                   viewport={"width": 1280, "height": 900})
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(BASE.format(venue=a.venue), wait_until="domcontentloaded")
        page.locator("script.query-state").first.wait_for(state="attached", timeout=30000)
        tree = read_category_tree(page)

        if a.list_categories:
            for c in tree:
                print(f"{c['slug']:35} {c['name']}")
                for s in c["subcategories"]:
                    print(f"    {s['slug']:31} {s['name']}")
            ctx.close(); return

        wanted = None if a.cats == "all" else set(a.cats.split(","))
        out, seen = [], set()
        for c in tree:
            if wanted and c["slug"] not in wanted:
                continue
            print(f"== {c['name']}")
            for s in c["subcategories"] or [c]:
                raw = fetch_sub(page, a.venue, s["slug"], a.max_per_sub, a.delay)
                new = 0
                for it in raw:
                    if it["id"] in seen:
                        continue
                    seen.add(it["id"]); new += 1
                    out.append(normalize(it, a.venue, c["name"], s["name"]))
                print(f"   {s['name']}: {new} items")
                time.sleep(a.delay)

        json.dump({"venue": a.venue, "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                   "count": len(out), "products": out},
                  open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print(f"\nSaved {len(out)} products -> {a.out}")
        ctx.close()


if __name__ == "__main__":
    main()
