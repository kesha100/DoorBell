# DoorBell

AI grocery autopilot: plans your week of meals within your budget, prices it with real Wolt Market prices, and has a bot fill your Wolt cart. You review the cart and pay in Wolt yourself.

## Folder map

| Folder | What's in it | Owner |
|---|---|---|
| `backend/` | API (FastAPI): meal plan, budget, OpenAI calls | Person 2 + Person 3 |
| `bot/` | Playwright bot: Wolt Market catalog scraper (`wolt_catalog.py`) and add-to-cart bot (`wolt_cart.py`) | Person 4 |
| `data/` | Wolt Market catalog (`wolt_market_catalog.json`) and the shop comparison material (`compare.json`, `compare.csv`, `compare_prices.py`, `delivery_notes.md`) | shared |
| `frontend/` | User interface | Person 1 |

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env   # then put your OPENAI_API_KEY in .env
```

## Running the backend

```bash
uvicorn backend.app.main:app --reload            # from the repo root; API docs at http://localhost:8000/docs
DOORBELL_BOT=fake uvicorn backend.app.main:app   # simulate the cart bot (no browser)
pytest backend/tests                             # tests mock the LLM, no API key needed
```

uvicorn listens on 127.0.0.1 only by default. The API has no login, so add `--host 0.0.0.0` (needed for the phone demo) only on a network you trust: anyone on it could start the bot or read the profile. Also set `DOORBELL_HOSTS=localhost,127.0.0.1,<laptop-ip>` (the API refuses other Host names, to block DNS rebinding) and add `http://<laptop-ip>:5500` to `DOORBELL_CORS`.

Then open the front end in live mode: `http://localhost:5500/frontend/?mock=0`.
The endpoints follow the contract at the top of `frontend/api.js`. An OpenAI model (`DOORBELL_MODEL`, default `gpt-5`, strict structured outputs) runs the preference chat and picks the meals and the exact Wolt products. Prices, budget, minimum-order and allergen checks are computed in code from `data/wolt_market_catalog.json`.
The plan returned by `/plan` carries an extra `shopping` field (product ids and pack counts); send the plan back unchanged and `/basket` prices it without another LLM call.
`/approve` runs `bot/wolt_cart.py` as a subprocess (a visible browser opens), and `/status/{job_id}` follows its output.
Profile and order history are stored in SQLite (`backend/doorbell.db`, gitignored).

Settings (env or `.env`): `OPENAI_API_KEY`, `DOORBELL_MODEL` (default `gpt-5`), `DOORBELL_CHAT_EFFORT` (default `low`), `DOORBELL_PLAN_EFFORT` (default `medium`; reasoning effort, only sent to gpt-5/o-series models), `DOORBELL_BOT` (`real`/`fake`), `DOORBELL_BOT_KEEP_OPEN` (seconds), `DOORBELL_CORS` (comma-separated origins allowed to call the API from a browser; default `http://localhost:5500,http://127.0.0.1:5500`. For the phone demo add `http://<laptop-ip>:5500`. Don't use `*`: the API has no login, so any website could start the bot), `DOORBELL_DB`.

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
