# DoorBell front end

The DoorBell website: plain HTML/CSS/JS, no build step, no npm.

| Path | What |
|---|---|
| `frontend/site/` | The website: chat-first ordering, meals, products, receipt page → pay in Wolt, My Bags, account, contact us |
| `frontend/api.js` | API client + the API contract the backend must match |
| `frontend/mock.js` | Demo backend in the browser (real Wolt catalog prices from `data/wolt_market_catalog.json`) |
| `frontend/assets/logo.jpg` | Logo |
| `frontend/index.html` | Redirects to `site/` |

## Run it

From the repo root:

- `http://localhost:5500/frontend/?mock=0`: live mode, calls `http://localhost:8000`
- `http://localhost:5500/frontend/?mock=0&api=http://192.168.1.20:8000`: live mode, backend on another laptop (only `localhost` or local-network addresses such as `192.168.x.x`, `10.x.x.x` or `name.local` are accepted)
- `?mock=1`: back to demo mode

Open http://localhost:5500/frontend/ (it goes to `frontend/site/`).

## Real backend

By default everything is answered by `mock.js`. To use the FastAPI backend add `?mock=0` to the URL, and `&api=http://<host>:8000` if it isn't on localhost (both are remembered; `?mock=1` switches back). The backend must allow CORS from the site's origin. The endpoints are documented at the top of `api.js`.

## Pages

- **chat start:** "What are we ordering?" with event cards (big family, repeat last week, New Year's Eve, birthday) and the paper-bag animation.
- **chat → meals → products:** answer chips, illustrated meal cards (swap/untick, load more), real Wolt products with +/− and a live budget.
- **receipt page:** full receipt, Pay in Wolt (the bot fills the Wolt cart, then redirects to Wolt where you pay) or Edit basket.
- **My Bags:** past orders as stacked cards; a card lifts and flips to show its meals and receipt.
- **account** and **contact us**.
