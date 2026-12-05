"""Settings, read from the environment / the repo's .env file."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]          # .../DoorBell
DATA = ROOT / "data"
BOT_DIR = ROOT / "bot"
load_dotenv(ROOT / ".env")

CATALOG_PATH = Path(os.getenv("DOORBELL_CATALOG", DATA / "wolt_market_catalog.json"))
DB_PATH = Path(os.getenv("DOORBELL_DB", ROOT / "backend" / "doorbell.db"))

MODEL = os.getenv("DOORBELL_MODEL", "gpt-5")    # any OpenAI model with structured outputs
CHAT_EFFORT = os.getenv("DOORBELL_CHAT_EFFORT", "low")       # short interview turns: keep them fast
PLAN_EFFORT = os.getenv("DOORBELL_PLAN_EFFORT", "medium")    # plan + budget math

# "real" runs bot/wolt_cart.py (visible Chromium); "fake" simulates the job (tests, demos without a browser)
BOT_MODE = os.getenv("DOORBELL_BOT", "real")
BOT_KEEP_OPEN_S = int(os.getenv("DOORBELL_BOT_KEEP_OPEN", "120"))

# Only the frontend dev server may call the API from a browser. The API has no auth, so "*" would let any
# website you visit start the cart bot or spend OpenAI credits. Phone on Wi-Fi: add http://<laptop-ip>:5500.
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "DOORBELL_CORS", "http://localhost:5500,http://127.0.0.1:5500").split(",") if o.strip()]
# Host header values the API answers to (blocks DNS rebinding). Phone demo: add the laptop's IP.
ALLOWED_HOSTS = [h.strip() for h in os.getenv("DOORBELL_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()]

MIN_ORDER_FT = 4500
VENUE = "wolt-market-lehel"
VENUE_URL = f"https://wolt.com/hu/hun/budapest/venue/{VENUE}"
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
