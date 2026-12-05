"""Runs the Wolt cart bot (bot/wolt_cart.py) as a subprocess and turns its output into status lines.

The bot uses Playwright's sync API and a visible browser, so it runs in its own process: it can't block
the API server, and bot/ stays exactly as Person 4 wrote it. Jobs live in memory (one demo machine)."""
import os
import re
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field

from . import config, db


@dataclass
class Job:
    id: str
    total_ft: int
    product_ids: list[str]
    lines: list[str] = field(default_factory=list)
    done: bool = False
    error: str | None = None
    proc: subprocess.Popen | None = None
    log: list[str] = field(default_factory=list)          # raw bot output, for debugging
    items: dict[str, dict] = field(default_factory=dict)  # basket items by product id
    skipped: list[str] = field(default_factory=list)      # product ids the bot couldn't add (not on Wolt)
    # what really went into Wolt's cart, as the bot read it back: id -> (qty, unit price, line price)
    actual: dict[str, tuple[int, float, float]] = field(default_factory=dict)
    wolt_units: int | None = None                         # Wolt's own cart count and total, read at the end
    wolt_total: float | None = None
    receipt_total_ft: int = 0                             # what the receipt said
    changes: list[str] = field(default_factory=list)      # differences between Wolt's cart and the receipt


JOBS: dict[str, Job] = {}

ADDING = re.compile(r"^Adding (.+?)\s+\(([\d.]+) Ft\)\.\.\.")
ADDED = re.compile(r"^\s*added: ")
SKIPPING = re.compile(r"^Skipping (.+?) \[([^\]]+)\]: ")
RESULT = re.compile(r"^RESULT (\S+) qty=(\d+) unit_ft=([\d.]+) line_ft=([\d.]+)")
CART = re.compile(r"^CART units=(\d+) total_ft=([\d.]+)")


def _short(name: str) -> str:
    return name.split(",")[0]


def _ft(x: float) -> str:
    return f"{round(x):,}".replace(",", " ") + " Ft"


def _compare(job: Job) -> None:
    """Wolt's cart vs the receipt: list the differences and make Wolt's total the one we report and save."""
    for pid, it in job.items.items():
        if pid in job.skipped or pid not in job.actual:
            continue
        qty, unit, _ = job.actual[pid]
        name, want, listed = _short(it["name"]), int(it["qty"]), float(it["price_ft"] or 0)
        if unit and abs(unit - listed) >= 1:
            job.changes.append(f"{name}: {_ft(unit)} each on Wolt (list said {_ft(listed)})")
        if qty < want:
            job.changes.append(f"{name}: {qty} in the cart, {want} ordered")
    added = sum(q for q, _, _ in job.actual.values())
    if job.wolt_units is not None and job.actual and job.wolt_units != added:
        job.changes.append(f"Wolt's cart has {job.wolt_units} items, the bot added {added}")
    total = job.wolt_total or (sum(line for _, _, line in job.actual.values()) if job.actual else None)
    if total:
        job.total_ft = round(total)
    else:                           # an older bot without read-back: at least take the skipped products off
        job.total_ft -= sum(int(job.items.get(i, {}).get("line_total_ft") or 0) for i in job.skipped)
    db.apply_wolt_cart(job.id, job.actual, set(job.skipped), job.total_ft)


def _bot_command(ids: list[str]) -> list[str]:
    # --empty-first: start from an empty cart (the bot's own browser profile), so the cart is exactly this order
    # and not this order on top of whatever an earlier or failed run left there
    return [sys.executable, "-u", str(config.BOT_DIR / "wolt_cart.py"),
            "--venue", config.VENUE, "--ids", ",".join(ids), "--keep-open", str(config.BOT_KEEP_OPEN_S),
            "--empty-first"]


def _finish(job: Job, ok: bool, error: str | None = None) -> None:
    if job.done:
        return
    if ok:
        _compare(job)
    job.done = True
    job.error = error
    db.set_history_status(job.id, "in_cart" if ok else "failed")


def _follow(job: Job) -> None:
    """Read the bot's stdout line by line and translate it for the user."""
    pending: str | None = None
    assert job.proc and job.proc.stdout
    for raw in job.proc.stdout:
        line = raw.rstrip()
        job.log.append(line)
        if line.startswith("cart at start:"):
            job.lines.append("Opening Wolt Market Lehel… ✓")
        elif m := ADDING.match(line):
            pending = _short(m.group(1))
        elif ADDED.match(line) and pending:
            job.lines.append(f"Adding {pending}… ✓")
            pending = None
        elif m := SKIPPING.match(line):         # no longer on Wolt: the bot carries on without it
            job.skipped.append(m.group(2))
            job.lines.append(f"{_short(m.group(1))}: not on Wolt right now, skipped")
            pending = None
        elif m := RESULT.match(line):           # what really went in (the bot read it back)
            job.actual[m.group(1)] = (int(m.group(2)), float(m.group(3)), float(m.group(4)))
        elif m := CART.match(line):
            job.wolt_units, job.wolt_total = int(m.group(1)), float(m.group(2)) or None
        elif "Wolt asks for login" in line:
            job.lines.append("Wolt asks you to log in: please log in in the browser window…")
        elif line.startswith("Cart opened"):
            job.lines.append("Checking the cart total… ✓")
            _finish(job, ok=True)             # the browser stays open a while so the user can look
    code = job.proc.wait()
    if not job.done:
        tail = next((l for l in reversed(job.log) if l.strip()), "")
        job.lines.append(f"The bot stopped before the cart was full ✗ ({tail[:160]})")
        _finish(job, ok=False, error=f"bot exited with code {code}")


def _simulate(job: Job, names: list[str]) -> None:
    """DOORBELL_BOT=fake: same lines as the real bot, without a browser."""
    time.sleep(0.3)
    job.lines.append("Opening Wolt Market Lehel… ✓")
    for n in names:
        time.sleep(0.3)
        job.lines.append(f"Adding {_short(n)}… ✓")
    job.lines.append("Checking the cart total… ✓")
    _finish(job, ok=True)


def start(basket: dict, plan: dict | None, address: str | None) -> Job:
    items = basket["items"]
    ids = [it["product_id"] for it in items for _ in range(max(1, int(it["qty"])))]   # qty 3 -> id three times
    job = Job(id="job_" + uuid.uuid4().hex[:10], total_ft=int(basket["total_ft"]), product_ids=ids,
              items={it["product_id"]: it for it in items}, receipt_total_ft=int(basket["total_ft"]))
    JOBS[job.id] = job
    db.add_history(job.id, basket, plan, address, status="filling")

    if config.BOT_MODE == "fake":
        threading.Thread(target=_simulate, args=(job, [it["name"] for it in items]), daemon=True).start()
        return job

    env = os.environ | {"PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
    job.proc = subprocess.Popen(_bot_command(ids), cwd=config.ROOT, env=env, text=True, encoding="utf-8",
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=1)
    threading.Thread(target=_follow, args=(job,), daemon=True).start()
    return job


def status(job_id: str) -> dict | None:
    job = JOBS.get(job_id)
    if job is None:
        return None
    return {"lines": list(job.lines) or ["Starting the Wolt bot…"], "done": job.done,
            "checkout_url": config.VENUE_URL if job.done and not job.error else None,
            "total_ft": job.total_ft, "error": job.error,
            "skipped": [_short(job.items.get(i, {}).get("name") or i) for i in job.skipped],
            "receipt_total_ft": job.receipt_total_ft, "changes": list(job.changes)}
