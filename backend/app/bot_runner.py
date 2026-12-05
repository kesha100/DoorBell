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


JOBS: dict[str, Job] = {}

ADDING = re.compile(r"^Adding (.+?)\s+\(([\d.]+) Ft\)\.\.\.")
ADDED = re.compile(r"^\s*added: ")
SKIPPING = re.compile(r"^Skipping (.+?) \[([^\]]+)\]: ")


def _short(name: str) -> str:
    return name.split(",")[0]


def _bot_command(ids: list[str]) -> list[str]:
    # --empty-first: start from an empty cart (the bot's own browser profile), so the cart is exactly this order
    # and not this order on top of whatever an earlier or failed run left there
    return [sys.executable, "-u", str(config.BOT_DIR / "wolt_cart.py"),
            "--venue", config.VENUE, "--ids", ",".join(ids), "--keep-open", str(config.BOT_KEEP_OPEN_S),
            "--empty-first"]


def _finish(job: Job, ok: bool, error: str | None = None) -> None:
    if job.done:
        return
    if ok and job.skipped:          # the cart holds less than the basket: correct the total and the saved order
        job.total_ft -= sum(int(job.items.get(i, {}).get("line_total_ft") or 0) for i in job.skipped)
        db.drop_history_items(job.id, set(job.skipped))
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
              items={it["product_id"]: it for it in items})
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
            "skipped": [_short(job.items.get(i, {}).get("name") or i) for i in job.skipped]}
