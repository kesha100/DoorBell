"""
Wolt add-to-cart test. Adds items to the cart, opens the cart, takes a screenshot and STOPS.
It never clicks checkout, never logs in, never types credentials, never pays.

Working steps (found 2026-12-05 on wolt.com/hu):
  1. Open the product URL directly:  .../venue/<venue>/<name-slug>-itemid-<id>
     -> the product modal opens  ([data-test-id=product-modal-container])
  2. (optional) quantity: [data-test-id="product-modal.quantity.increment"]
  3. Click "Hozzáadás <price>"  [data-test-id="product-modal.submit"]
  4. Cart button in header:     [data-test-id=cart-view-button]  ("<n> Rendelés megtekintése <total>")
  5. Click it -> cart drawer opens -> screenshot.
  Products drift out of our catalog scrape: a delisted item's URL redirects to the venue page
  (no "itemid-" in the URL, no product modal). Such items are skipped ("Skipping <name> [<id>]: ...")
  and the run continues; repeated ids are added once with a quantity (a,a,b -> 2x a, 1x b).
  The quantity is read back from the add button's price (qty x unit price; fast + clicks can get lost)
  and reported as "RESULT <id> qty= unit_ft= line_ft="; before opening the cart the bot reports
  Wolt's own count and total as "CART units= total_ft=". bot_runner compares them with the receipt.
  Guests can fill the cart without logging in; login is only needed at checkout.
  If Wolt shows a login dialog instead, the script waits for YOU to log in in the
  browser window (it polls; it never types anything there).

Usage
  python wolt_cart.py                         # 2 cheap default items from wolt_market_catalog.json
  python wolt_cart.py --ids <itemid>,<itemid>
  python wolt_cart.py --empty-first           # remove what's already in the guest cart first
"""
import argparse, json, re, sys, time
from playwright.sync_api import sync_playwright
from pathlib import Path

HERE = Path(__file__).resolve().parent            # .../DoorBell/bot
DATA = HERE.parent / "data"                         # .../DoorBell/data
SHOTS = HERE / "explore_out"                     # screenshots (gitignored, may show personal data)
PROFILE = str(HERE / "bot-profile")                 # persistent Chromium profile (gitignored)

VENUE_URL = "https://wolt.com/hu/hun/budapest/venue/{venue}"
LOGIN_RE = re.compile(r"bejelentkez|Jelentkezz be|Log in|Sign in", re.I)


def login_dialog_open(page):
    for d in page.locator("[role=dialog], [aria-modal=true]").all():
        try:
            if d.is_visible() and LOGIN_RE.search(d.inner_text()[:400]):
                return True
        except Exception:
            pass
    return False


def wait_for_user_login(page, timeout_s):
    print("\n>>> Wolt asks for login. Please log in YOURSELF in the browser window.")
    print(f">>> Waiting up to {timeout_s // 60} min (polling every 5 s)...", flush=True)
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if not login_dialog_open(page):
            print(">>> Login dialog gone, continuing.", flush=True)
            return True
        time.sleep(5)
    return False


def dismiss_cookie_banner(page, timeout=3000):
    """Cookie banner can appear late and cover everything -> 'necessary only'."""
    try:
        page.get_by_role("button", name="Csak a szükségesek használata").first.click(timeout=timeout)
        print("  cookie banner -> necessary only", flush=True)
        time.sleep(1)
    except Exception:
        pass


def handle_saved_cart_prompt(page, keep=True):
    """Wolt asks "Folytatod a rendelést?" (continue your saved cart?) -> Igen / Nem."""
    title = page.get_by_text("Folytatod a rendelést?")
    try:
        title.first.wait_for(state="visible", timeout=8000)
    except Exception:
        return  # no prompt this time
    want = "Igen" if keep else "Nem"
    for attempt in range(4):
        dismiss_cookie_banner(page, timeout=800)   # banner can cover the buttons
        try:
            box = page.locator("[role=dialog], [aria-modal=true]").filter(has=title.first).last
            btn = box.locator("button", has_text=re.compile(f"^{want}$")).first
            btn.scroll_into_view_if_needed(timeout=2000)
            btn.click(timeout=3000)
            title.first.wait_for(state="hidden", timeout=4000)
            print(f"  saved-cart prompt -> {want}", flush=True)
            time.sleep(1)
            return
        except Exception:
            time.sleep(1)
    raise RuntimeError("Could not answer the 'Folytatod a rendelést?' prompt")


# Note: the "Hová szeretnél rendelni?" address popover does not block adding to cart.
# Do NOT press Escape to close it: Escape also closes the product modal.


def cart_count(page):
    """Number at the start of the cart button ("2 Rendelés megtekintése 256 Ft"); 0 if empty."""
    m = re.match(r"\s*(\d+)", cart_text(page))
    return int(m.group(1)) if m else 0


def visible_cart_button(page):
    return page.locator("[data-test-id=cart-view-button]:visible").first


def cart_text(page):
    b = page.locator("[data-test-id=cart-view-button]")
    return b.first.inner_text().replace("\n", " ") if b.count() else "(no cart button)"


def group_ids(ids):
    """['a', 'a', 'b'] -> [('a', 2), ('b', 1)], first-seen order: one page visit per product."""
    counts = {}
    for i in ids:
        counts[i] = counts.get(i, 0) + 1
    return list(counts.items())


def product_modal_ready(page, submit, timeout_s=10):
    """True when the add button shows; False if the product is gone (redirect to the venue) or never loads."""
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            if submit.is_visible():
                return True
        except Exception:
            pass
        if "itemid-" not in page.url:        # delisted: Wolt redirected to the venue page
            return False
        time.sleep(0.5)
    return False


HUF_RE = re.compile(r"(\d[\d\s  ]*(?:,\d+)?)\s*Ft")


def huf(text):
    """First forint amount in a Wolt label: "Hozzáadás 1 572,40 Ft" -> 1572.4 (None if there is none)."""
    m = HUF_RE.search(text or "")
    if not m:
        return None
    return float(re.sub(r"[\s  ]", "", m.group(1)).replace(",", "."))


def set_quantity(page, submit, qty):
    """Press + until the add button shows qty x the unit price. Fast clicks can get lost, so read it back.
    Returns (quantity actually set, Wolt's unit price, label)."""
    label = submit.inner_text().replace("\n", " ")
    unit = huf(label)                            # with quantity 1 the button shows the unit price
    inc = page.locator('[data-test-id="product-modal.quantity.increment"]').first
    got, presses = 1, 0
    while unit and got < qty and presses < qty + 3:
        inc.click(); presses += 1
        t0 = time.time()
        while time.time() - t0 < 1.5:            # wait for the price on the button to follow
            label = submit.inner_text().replace("\n", " ")
            now = round((huf(label) or unit) / unit)
            if now > got:
                got = now
                break
            time.sleep(0.15)
    if not unit:                                 # price unreadable: fall back to the old blind clicks
        for _ in range(qty - 1):
            inc.click()
        label, got = submit.inner_text().replace("\n", " "), qty
    return got, unit, label


def add_item(page, url, qty, login_wait, keep_cart=True, pid=""):
    """Add `qty` of one product. Returns False (and adds nothing) if the product isn't on Wolt any more.
    Prints a machine-readable RESULT line with what really went in (quantity, Wolt's unit price)."""
    page.goto(url, wait_until="domcontentloaded")
    dismiss_cookie_banner(page)
    handle_saved_cart_prompt(page, keep_cart)
    dismiss_cookie_banner(page, timeout=1000)
    submit = page.locator('[data-test-id="product-modal.submit"]').first
    if not product_modal_ready(page, submit):
        return False
    got, unit, label = set_quantity(page, submit, qty)
    submit.click()
    time.sleep(2)
    if login_dialog_open(page):
        if not wait_for_user_login(page, login_wait):
            raise SystemExit("Login not completed in time, stopping.")
        page.goto(url, wait_until="domcontentloaded")          # retry once after login
        submit = page.locator('[data-test-id="product-modal.submit"]').first
        submit.wait_for(state="visible", timeout=20000)
        got, unit, label = set_quantity(page, submit, qty)
        submit.click(); time.sleep(2)
    print(f"  added: {label}  -> cart now: {cart_text(page)}", flush=True)
    line = huf(label)
    print(f"RESULT {pid} qty={got} unit_ft={unit or 0:g} line_ft={line or 0:g}", flush=True)
    return True


def empty_cart(page):
    visible_cart_button(page).click(timeout=5000)
    time.sleep(2)
    for _ in range(30):   # click every visible decrement/remove in the cart drawer
        dec = page.locator('[role=dialog] [data-test-id$="decrement"], [role=dialog] button[aria-label*="eltávolítása"]')
        if not dec.count():
            break
        dec.first.click(); time.sleep(0.7)
    page.keyboard.press("Escape"); time.sleep(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--venue", default="wolt-market-lehel")
    ap.add_argument("--catalog", default=str(DATA / "wolt_market_catalog.json"))
    ap.add_argument("--ids", help="comma-separated item ids (default: 2 cheap items from catalog)")
    ap.add_argument("--empty-first", action="store_true")
    ap.add_argument("--login-wait", type=int, default=600)
    ap.add_argument("--keep-open", type=int, default=20, help="seconds to keep the window open at the end")
    ap.add_argument("--shot", default=str(SHOTS / "wolt_cart.png"))
    ap.add_argument("--demo", action="store_true",
                    help="slow, narrated run; keeps the window open until you press Enter")
    a = ap.parse_args()

    products = {p["id"]: p for p in json.load(open(a.catalog, encoding="utf-8"))["products"]}
    if a.ids:
        chosen = [(products[i], qty) for i, qty in group_ids(a.ids.split(","))]
    else:
        cheap = sorted((p for p in products.values() if p["available"] and p["price_ft"]), key=lambda p: p["price_ft"])
        chosen = [(p, 1) for p in cheap[:2]]

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(PROFILE, headless=False, locale="hu-HU",
                                                   viewport={"width": 1280, "height": 900},
                                                   slow_mo=400 if a.demo else 0)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        pause = (lambda: time.sleep(1.5)) if a.demo else (lambda: None)
        if a.demo:
            print("Opening Wolt Market Lehel...", flush=True)
        page.goto(VENUE_URL.format(venue=a.venue), wait_until="domcontentloaded")
        time.sleep(4)
        handle_saved_cart_prompt(page, keep=not a.empty_first)
        for label in ["Csak a szükségesek használata", "Bezárás"]:   # cookie banner (necessary only), auto login popup
            try:
                page.get_by_role("button", name=label).first.click(timeout=2500)
            except Exception:
                pass
        print("cart at start:", cart_text(page))
        if a.empty_first and cart_count(page) > 0:
            try:
                empty_cart(page); print("cart after emptying:", cart_text(page))
            except Exception as e:
                print("  (could not empty the cart, continuing:", type(e).__name__, ")")

        skipped = []
        for n, (it, qty) in enumerate(chosen):
            print(f"Adding {f'{qty}× ' if qty > 1 else ''}{it['name']}  ({it['price_ft']} Ft)...", flush=True)
            pause()
            ok = add_item(page, it["url"], qty, a.login_wait, keep_cart=(n > 0 or not a.empty_first),  # "Nem" only on the 1st prompt
                          pid=it["id"])
            if not ok:
                skipped.append(it)
                print(f"Skipping {it['name']} [{it['id']}]: not available on Wolt right now", flush=True)
        print(f"Skipped: {len(skipped)}", flush=True)
        if len(skipped) == len(chosen):
            print("None of the products could be added (not on Wolt right now). Stopping.", flush=True)
            ctx.close()
            sys.exit(2)

        pause()
        time.sleep(1.5)                          # let the cart button catch up with the last add
        ct = cart_text(page)                     # "39 Rendelés megtekintése 27 488,20 Ft": Wolt's own count and total
        print(f"CART units={cart_count(page)} total_ft={huf(ct) or 0:g}  ({ct})", flush=True)
        if a.demo:
            print("Opening the cart...", flush=True)
        visible_cart_button(page).click(timeout=10000)
        time.sleep(3)
        page.screenshot(path=a.shot)
        print(f"\nCart opened, screenshot -> {a.shot}. STOPPING here (no checkout, no payment).")
        if a.demo:
            input("\nThe cart is open in the browser. Press Enter here to close the browser... ")
        else:
            time.sleep(a.keep_open)
        ctx.close()


if __name__ == "__main__":
    main()
