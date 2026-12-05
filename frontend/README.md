# DoorBell front end (Person 1)

Two versions share one API client (`api.js`), one demo backend (`mock.js`) and the same saved progress:

| Path | What |
|---|---|
| `frontend/` | **Phone app** (main): home with spending, my weeks, plan, basket, history & spending chart, profile with addresses. Logo in `assets/`. |
| `frontend/site/` | **Website** (main demo): chat-first ordering, meals, products, receipt page → pay in Wolt, My Bags, account, contact us |

Phone app screens: **home** (hi + last-30-days spending + week cards + last orders) · **plan** (tap a day for its products, swap) · **+** (chat sheet; with a saved profile it just asks "same as usual?") · **basket** (tiles with − / + / ×, sticky total + checks + approve → progress → pay in Wolt) · **me** (name, email, phone, delivery addresses with a default, household, weekly/monthly budget, diet/allergy/cuisine chips, reminder) · **history** (6-week spent-vs-budget chart, averages, past weeks → detail → "repeat this week").
In demo mode the profile and history are stored in the browser (`localStorage`) and 6 past weeks are generated from real Wolt products. "Reset demo data" in **me** starts over.

A mobile-first web app that behaves like a phone app: you can add it to the home screen (PWA).
It's plain HTML/CSS/JS, so there's no build step and no npm.

| File | What it does |
|---|---|
| `index.html` | App shell (top bar, screen area, bottom button bar) |
| `styles.css` | All styling (green accent, max width 430 px, big tap targets) |
| `app.js` | Hash router + the 6 screens: welcome → chat → plan → basket → filling → done |
| `api.js` | API client **and the API contract** (read the comment at the top) |
| `mock.js` | Fake backend for demo mode; basket prices come from `../data/wolt_market_catalog.json` |
| `manifest.json`, `icon.svg`, `sw.js` | Makes it installable / work offline |

## Run it

From the **DoorBell root** (not from `frontend/`, because the mock reads `../data/`):

```bash
python3 -m http.server 5500
```

Open http://localhost:5500/frontend/

**On your phone:** connect to the same Wi-Fi and open `http://<laptop-ip>:5500/frontend/`.
Find the laptop's IP with `ipconfig getifaddr en0` (Mac).
Then use Share → "Add to Home Screen" (iPhone) or ⋮ → "Install app" (Android).

## Demo data vs the real backend

The app starts in **demo mode** (`MOCK = true`): everything is answered by `mock.js` in the browser, and the top bar says "demo data".

To use the real FastAPI backend, add parameters to the URL once (they're remembered):

- `http://localhost:5500/frontend/?mock=0`: live mode, calls `http://localhost:8000`
- `http://localhost:5500/frontend/?mock=0&api=http://192.168.1.20:8000`: live mode, backend on another laptop (only `localhost` or local-network addresses such as `192.168.x.x`, `10.x.x.x` or `name.local` are accepted)
- `?mock=1`: back to demo mode

The backend must allow CORS from the front end's origin (FastAPI `CORSMiddleware` with `allow_origins=["*"]` is fine for the hackathon).

To start over, use the welcome screen's "Start over" button, or clear the site's storage.

## Website (frontend/site)

Open http://localhost:5500/frontend/site/ (run `python3 -m http.server 5500` from the repo root).
Same `api.js` / `mock.js` contract; add `?mock=0` (and `&api=http://host:8000`) to use the real backend.

- **chat start:** "What are we ordering?" with event cards (big family, repeat last week, New Year's Eve, birthday) and the paper-bag animation.
- **chat → meals → products:** answer chips, illustrated meal cards (swap/untick, load more), real Wolt products with +/− and a live budget.
- **receipt page:** full receipt, Pay in Wolt (bot fills the cart, then redirects to Wolt) or Edit basket.
- **My Bags:** past orders as stacked cards; a card lifts and flips to show its meals and receipt.
- **account** and **contact us** pages.
