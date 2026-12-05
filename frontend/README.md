# DoorBell front end (Person 1)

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
- `http://localhost:5500/frontend/?mock=0&api=http://192.168.1.20:8000`: live mode, backend on another laptop
- `?mock=1`: back to demo mode

The backend must allow CORS from the front end's origin (FastAPI `CORSMiddleware` with `allow_origins=["*"]` is fine for the hackathon).

To start over, use the welcome screen's "Start over" button, or clear the site's storage.

## Website version (desktop)

`frontend/web/` is the desktop website: http://localhost:5500/frontend/web/
It uses the same `api.js` and `mock.js` (same contract, same `?mock=0` switch) and shares its saved progress with the phone app.

- **my weeks:** a dashboard of colourful week cards. The big **+** in the black dock starts a new week (the preferences chat opens in a pop-up).
- **this week:** each day's dinner with its real Wolt products and a swap button, then the swaps that saved money.
- **wolt market:** browse the catalogue by category or search it, and add extras to the basket.
- **Right panel:** the basket total, budget bar, checks, item cards with × to remove, then "approve & fill wolt cart" → progress → "pay in wolt".

Fonts come from Google Fonts (Instrument Serif + Manrope); offline it falls back to system fonts.
