# DoorBell

AI grocery autopilot: plans your week of meals within your budget, prices it with real Wolt Market prices, and has a bot fill your Wolt cart. You review the cart and pay in Wolt yourself.

## Folder map


| Folder | What's in it | Owner |
|---|---|---|
| `backend/` | API (FastAPI): meal plan, budget, Claude calls | Person 2 + Person 3 |
| `bot/` | Playwright bot: Wolt Market catalog scraper (`wolt_catalog.py`) and add-to-cart bot (`wolt_cart.py`) | Person 4 |
| `data/` | Wolt Market catalog (`wolt_market_catalog.json`) and the shop comparison material (`compare.json`, `compare.csv`, `compare_prices.py`, `delivery_notes.md`) | shared |
| `frontend/` | User interface | Person 1 |

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env   # then put your ANTHROPIC_API_KEY in .env
```

## Running the bot scripts

The scripts work from any folder: paths are resolved from the script's own location.
The browser profile is kept in `bot/bot-profile/` and screenshots in `bot/explore_out/` (both gitignored; never commit them, they can hold login cookies and personal data).

```bash
# Refresh the Wolt Market catalog -> data/wolt_market_catalog.json
python bot/wolt_catalog.py --headless
python bot/wolt_catalog.py --list-categories

# Add items to the Wolt cart (opens a visible browser, stops at the cart: no checkout, no payment)
python bot/wolt_cart.py                      # 2 cheap default items from the catalog
python bot/wolt_cart.py --ids <id1>,<id2>    # specific catalog item ids

# Re-run the price comparison Wolt vs Auchan vs Tesco -> data/compare.json, data/compare.csv
python data/compare_prices.py --shops wolt,auchan
```

## Mocked for now

- **Weekly schedule**: the plan is generated on demand; no automatic weekly run yet.
- **User Wolt login**: the bot uses a guest cart / a local browser profile; no real per-user Wolt sign-in.
- **Checkout and payment**: out of scope by design; the bot stops at the cart and the user pays in Wolt.
- **Other shops** (Auchan, Tesco, ...): only in the comparison data, not in the product.
