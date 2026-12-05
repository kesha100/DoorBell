"""
Compare staple-food prices: Wolt Market Lehel (baseline) vs Auchan (auchan.hu own shop) vs Tesco (bevasarlas.tesco.hu).

No login, no cart, small delays. Each shop is searched the way the site itself searches:
  - Wolt:   POST consumer-api.wolt.com/.../venues/slug/<venue>/assortment/items/search  {"q": ...}
            (same public web-client headers as wolt_catalog.py; prices in fillér)
  - Auchan: types the query into the site's own search box and reads the JSON the page loads
            (api/v2/cache/products?...multipleSubstring[]=<q>); cookie dialog -> "Összes elutasítása"
  - Tesco:  opens the site; if its bot protection answers "Access Denied" the shop is marked blocked
            (we do not try to get around it).

For every staple the cheapest *reasonable* match (keyword include/exclude rules) by unit price is chosen.
The weekly basket cost = unit price x basket quantity (e.g. 2 l milk, 10 eggs, 1 kg chicken breast).

Run:  python data/compare_prices.py            (all shops)
      python data/compare_prices.py --shops wolt,auchan
Out:  compare.json, compare.csv
"""
import argparse, csv, json, re, sys, time
from playwright.sync_api import sync_playwright

from pathlib import Path

HERE = Path(__file__).resolve().parent             # .../DoorBell/data
BOT = HERE.parent / "bot"
sys.path.insert(0, str(BOT))
from wolt_catalog import API_HEADERS, slugify  # noqa: E402

# key, label, query, include (all must match), exclude, unit (kg|l|db), weekly qty
STAPLES = [
    ("milk", "Tej 2,8% (1 l)", "tej 2,8", [r"\btej\b", r"2[,.]8"], r"kakaó|ízű|tejföl|joghurt|kávé|tejszín|ital|laktózmentes|por", "l", 2),
    ("bread", "Kenyér", "kenyér", [r"kenyér"], r"morzsa|pirított|chips|gluténmentes|tortilla|toast|kenyérliszt|keverék|lisztkeverék|szelet\b", "kg", 1),
    ("eggs", "Tojás (10 db)", "tojás", [r"tojás"], r"csoki|kinder|tészta|festék|nyuszi|főtt|fürj|meglepetés|tojáslikőr|tojásfehérje|por|tojásos", "db", 10),
    ("chicken_breast", "Csirkemell filé", "csirkemell", [r"csirkemell"], r"csontos|sonka|felvágott|párizsi|nugget|panír|sült|füstölt|grill|pástétom|kolbász|virsli|rántott|csíkok|fasírt|szendvics|saláta|konzerv|gyros|pácolt|bébi", "kg", 1),
    ("chicken_legs", "Csirkecomb", "csirkecomb", [r"csirke.*comb|comb.*csirke"], r"sült|füstölt|panír|pácolt|grill|rántott|főtt|konzerv|felvágott", "kg", 1),
    ("pork", "Sertéskaraj", "sertéskaraj", [r"karaj"], r"füstölt|sonka|felvágott|kolbász|főtt|szalonna|pácolt|bacon|sült|konzerv", "kg", 1),
    ("pasta", "Spagetti (500 g)", "spagetti", [r"spagetti"], r"szósz|bolognai|kész|leves|mártás|gluténmentes|teljes", "kg", 1),
    ("rice", "Rizs (1 kg)", "rizs", [r"\brizs\b"], r"tejberizs|felfújt|rizstészta|rizsliszt|szelet|ital|chips|puffasztott|főzőtasak|párolt|kész|mikro|saláta|ecet|olaj|kaja|bébi", "kg", 1),
    ("potatoes", "Burgonya", "burgonya", [r"burgonya"], r"chips|püré|hasáb|fagyaszt|krokett|édesburgonya|szirom|pirított|sült|chio|steak|gerezd|röszti|keményítő|pehely|tészta|saláta", "kg", 2),
    ("onions", "Vöröshagyma", "vöröshagyma", [r"vöröshagyma"], r"pirított|szárított|ecetes|chips|krém|lekvár|chutney|szósz|burger|mártás|chili", "kg", 1),
    ("carrots", "Sárgarépa", "sárgarépa", [r"sárgarépa|répa"], r"\blé\b|püré|bébi|konzerv|fagyaszt|torta|chips|cékla|petrezselyem", "kg", 1),
    ("tomatoes", "Paradicsom", "paradicsom", [r"paradicsom"], r"\blé\b|sűrített|passata|konzerv|hámozott|szósz|ketchup|aszalt|szárított|püré|chips|leves|darabolt|ivó|ízű|pesto|zakuszka|lecsó|mártás|bébi|chili", "kg", 1),
    ("cucumber", "Kígyóuborka (db)", "kígyóuborka", [r"kígyóuborka"], r"savanyú|csemege|ecetes|kovászos|saláta|chips|krém|\blé\b|tzatziki|mini|snack", "db", 2),
    ("apples", "Alma", "alma", [r"\balma\b"], r"\blé\b|chips|szirom|püré|bébi|ecet|ital|cider|aszalt|kompót|almás|ízű|tea|sampon|illat|szelet|snack|smoothie|muffin|rétes|ropogós", "kg", 2),
    ("bananas", "Banán (db)", "banán", [r"^banán"], r"chips|ízű|püré|szárított", "db", 6),
    ("butter", "Vaj (250 g)", "vaj", [r"\bvaj\b|teavaj"], r"vajkrém|margarin|növényi|mogyoró|kakaó|shea|vajas|ízesített|fokhagymás|zöldfűszeres|krém|ghí|ghee|tészta|keksz|sütemény", "kg", 0.25),
    ("cheese", "Trappista sajt", "trappista", [r"trappista"], r"reszelt|light|füstölt|chips|snack|rúd|sajtkrém|szendvics|pizza", "kg", 0.5),
    ("yogurt", "Natúr joghurt", "natúr joghurt", [r"joghurt", r"natúr"], r"ital|laktózmentes|növényi|kókusz|zab|szója|mandula|görög|vaníliás|gyümölcs|bébi|keksz|müzli|szósz", "kg", 0.5),
    ("sour_cream", "Tejföl 20%", "tejföl", [r"tejföl"], r"light|laktózmentes|szósz|mártogató|ízesített|chips|fokhagymás|hagymás|növényi|12\s?%|10\s?%", "kg", 0.5),
    ("flour", "Búzafinomliszt (1 kg)", "finomliszt", [r"finomliszt|bl\s?55"], r"rétes|teljes|zab|rizs|kukorica|tönköly|gluténmentes|kenyér|pizza|palacsinta|keverék|sütőpor|kalács|rozs", "kg", 1),
    ("oil", "Napraforgó olaj (1 l)", "napraforgó olaj", [r"napraforgó", r"olaj"], r"spray|hidegen|tök|szezám|chips|tonhal|szardínia|hal|mag\b|pörkölt|hántolt|sült|mix|keverék", "l", 1),
    ("sugar", "Kristálycukor (1 kg)", "kristálycukor", [r"kristálycukor"], r"nád|barna|vaníli|porcukor|kocka|xilit|eritrit|csökkentett|édesítő|befőz|zselé", "kg", 1),
]
UNIT_ALIASES = {"kilogram": "kg", "kg": "kg", "litre": "l", "liter": "l", "l": "l", "piece": "db", "db": "db",
                "g": "g", "gram": "g", "ml": "ml", "millilitre": "ml"}


def to_unit(price_per, base, unit, want, weight_per_piece=None):
    """Convert a unit price (price per <base> <unit>) to price per 1 <want>. None if impossible."""
    u = UNIT_ALIASES.get((unit or "").lower(), (unit or "").lower())
    if price_per is None:
        return None
    p = price_per / (base or 1)
    if u == "g": u, p = "kg", p * 1000
    if u == "ml": u, p = "l", p * 1000
    if u == want:
        return p
    if want == "db" and u == "kg" and weight_per_piece:      # loose veg sold per kg
        return p * weight_per_piece
    return None


def matches(name, inc, exc):
    n = name.lower()
    return all(re.search(r, n) for r in inc) and not re.search(exc, n)


def pick(cands, st):
    key, label, q, inc, exc, unit, qty = st
    ok = [c for c in cands if c["unit_price"] is not None and matches(c["name"], inc, exc) and c.get("available", True)]
    if not ok:
        return None, len(cands)
    best = min(ok, key=lambda c: c["unit_price"])
    return best, len(ok)


# ---------------------------------------------------------------- Wolt
def wolt_search(page, venue, q):
    r = page.request.post(
        f"https://consumer-api.wolt.com/consumer-api/consumer-assortment/v1/venues/slug/{venue}/assortment/items/search?language=hu",
        headers={**API_HEADERS, "content-type": "application/json"}, data=json.dumps({"q": q}))
    if r.status != 200:
        raise RuntimeError(f"HTTP {r.status}")
    out = []
    for it in r.json().get("items", []):
        up = it.get("unit_price") or {}
        out.append({"name": it["name"], "price": it["price"] / 100,
                    "unit_price_raw": (up.get("price"), up.get("base"), up.get("unit")),
                    "available": it.get("disabled_info") is None,
                    "url": f"https://wolt.com/hu/hun/budapest/venue/{venue}/{slugify(it['name'])}-itemid-{it['id']}"})
    return out


def wolt_unitize(c, want):
    p, base, unit = c["unit_price_raw"]
    c["unit_price"] = to_unit(p / 100 if p else None, base, unit, want)
    return c


# ---------------------------------------------------------------- Auchan
def auchan_open(page):
    page.goto("https://auchan.hu/shop", wait_until="domcontentloaded")
    time.sleep(4)
    for n in ["Összes elutasítása", "Dialógus bezárása"]:   # cookies: reject non-essential
        try:
            page.get_by_role("button", name=n).first.click(timeout=4000); time.sleep(1)
        except Exception:
            pass


def auchan_search(page, q):
    box = page.get_by_placeholder("Termékek és információk keresése").first
    box.click(timeout=10000)
    box.fill("")
    with page.expect_response(lambda r: "api/v2/cache/products" in r.url and "multipleSubstring" in r.url
                              and r.request.method == "GET", timeout=20000) as resp:
        page.keyboard.type(q, delay=60)
        page.keyboard.press("Enter")
    d = resp.value.json()
    out = []
    for it in d.get("results", []):
        v = it["defaultVariant"]
        pr = v.get("price") or {}
        pk = v.get("packageInfo") or {}
        up = (pk.get("unitPrice") or {})
        loose = v.get("loose") or {}
        out.append({"name": v["name"], "price": pr.get("grossDiscounted", pr.get("gross")),
                    "was": pr.get("gross") if pr.get("isDiscounted") else None,
                    "unit_price_raw": (up.get("grossDiscounted", up.get("gross")), 1, (pk.get("packageUnit") or "").lower()),
                    "wpp": loose.get("weightPerPiece") if loose.get("loose") else None,
                    "available": (v.get("cartInfo") or {}).get("availability", "available") == "available",
                    "url": f"https://auchan.hu/shop/{it.get('slug') or ''}" if it.get("slug") else None})
    page.keyboard.press("Escape")
    return out


def auchan_unitize(c, want):
    p, base, unit = c["unit_price_raw"]
    c["unit_price"] = to_unit(p, base, unit, want, c.get("wpp"))
    return c


# ---------------------------------------------------------------- Tesco
def tesco_check(page):
    r = page.goto("https://bevasarlas.tesco.hu/groceries/hu-HU/", wait_until="domcontentloaded")
    time.sleep(4)
    blocked = (r is not None and r.status == 403) or "Access Denied" in page.title()
    return not blocked, (r.status if r else None)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shops", default="wolt,auchan,tesco")
    ap.add_argument("--venue", default="wolt-market-lehel")
    ap.add_argument("--delay", type=float, default=1.0)
    ap.add_argument("--out", default=str(HERE / "compare"), help="output file prefix")
    a = ap.parse_args()
    shops = a.shops.split(",")
    result = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "shops": {}, "staples": []}
    picks = {st[0]: {} for st in STAPLES}

    with sync_playwright() as p:
        if "wolt" in shops:
            ctx = p.chromium.launch_persistent_context(str(BOT / "bot-profile"), headless=False, locale="hu-HU",
                                                       viewport={"width": 1280, "height": 900})
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(f"https://wolt.com/hu/hun/budapest/venue/{a.venue}", wait_until="domcontentloaded")
            time.sleep(3)
            print("== Wolt Market Lehel")
            for st in STAPLES:
                try:
                    cands = [wolt_unitize(c, st[5]) for c in wolt_search(page, a.venue, st[2])]
                    best, n = pick(cands, st)
                except Exception as e:
                    best, n = None, f"error {e}"
                picks[st[0]]["wolt"] = best
                print(f"   {st[1]:24} -> {best['name'] + ' | ' + str(best['price']) + ' Ft' if best else 'NO MATCH ' + str(n)}")
                time.sleep(a.delay)
            result["shops"]["wolt"] = {"name": f"Wolt: {a.venue}", "status": "ok"}
            ctx.close()

        if "auchan" in shops or "tesco" in shops:
            ctx = p.chromium.launch_persistent_context(str(BOT / "bot-profile-stores"), headless=False, locale="hu-HU",
                                                       viewport={"width": 1280, "height": 900})
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            if "auchan" in shops:
                print("== Auchan (auchan.hu)")
                auchan_open(page)
                for st in STAPLES:
                    try:
                        cands = [auchan_unitize(c, st[5]) for c in auchan_search(page, st[2])]
                        best, n = pick(cands, st)
                    except Exception as e:
                        best, n = None, f"error {type(e).__name__}"
                    picks[st[0]]["auchan"] = best
                    print(f"   {st[1]:24} -> {best['name'] + ' | ' + str(best['price']) + ' Ft' if best else 'NO MATCH ' + str(n)}")
                    time.sleep(a.delay)
                result["shops"]["auchan"] = {"name": "Auchan (auchan.hu)", "status": "ok"}
            if "tesco" in shops:
                ok, status = tesco_check(page)
                print(f"== Tesco: {'reachable' if ok else f'BLOCKED by bot protection (HTTP {status}, Access Denied)'}")
                result["shops"]["tesco"] = {"name": "Tesco (bevasarlas.tesco.hu)",
                                            "status": "ok" if ok else f"blocked (HTTP {status} Access Denied)"}
                # Price reading for Tesco is only attempted when the site lets the browser in.
            ctx.close()

    # ---- assemble
    shop_keys = [s for s in ("wolt", "auchan", "tesco") if s in result["shops"]]
    totals = {s: 0.0 for s in shop_keys}
    complete = {s: True for s in shop_keys}
    rows = []
    for key, label, q, inc, exc, unit, qty in STAPLES:
        entry = {"key": key, "label": label, "unit": unit, "weekly_qty": qty, "shops": {}}
        for s in shop_keys:
            b = picks[key].get(s)
            if b:
                cost = round(b["unit_price"] * qty)
                totals[s] += cost
                entry["shops"][s] = {"product": b["name"], "pack_price_ft": b["price"], "was_ft": b.get("was"),
                                     "unit_price_ft": round(b["unit_price"], 1), "per": unit,
                                     "weekly_cost_ft": cost, "url": b.get("url")}
            else:
                complete[s] = False
                entry["shops"][s] = None
        avail = {s: v["unit_price_ft"] for s, v in entry["shops"].items() if v}
        entry["cheapest"] = min(avail, key=avail.get) if avail else None
        result["staples"].append(entry)
        rows.append(entry)
    result["weekly_basket"] = {s: {"total_ft": round(totals[s]), "complete": complete[s]} for s in shop_keys}
    # fair total: only staples found in every shop
    common = [e for e in rows if all(e["shops"].get(s) for s in shop_keys if result["shops"][s]["status"] == "ok")]
    result["weekly_basket_common_items"] = {
        "items": [e["key"] for e in common],
        "totals": {s: sum(e["shops"][s]["weekly_cost_ft"] for e in common)
                   for s in shop_keys if result["shops"][s]["status"] == "ok"}}
    json.dump(result, open(a.out + ".json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    with open(a.out + ".csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        hdr = ["staple", "unit", "weekly_qty"]
        for s in shop_keys:
            hdr += [f"{s}_product", f"{s}_pack_price_ft", f"{s}_unit_price_ft", f"{s}_weekly_cost_ft"]
        w.writerow(hdr + ["cheapest"])
        for e in rows:
            r = [e["label"], e["unit"], e["weekly_qty"]]
            for s in shop_keys:
                v = e["shops"].get(s)
                r += [v["product"], v["pack_price_ft"], v["unit_price_ft"], v["weekly_cost_ft"]] if v else ["", "", "", ""]
            w.writerow(r + [e["cheapest"] or ""])
    print("\nWeekly basket (common items):", result["weekly_basket_common_items"]["totals"])
    print("Saved " + a.out + ".json, " + a.out + ".csv")


if __name__ == "__main__":
    main()
