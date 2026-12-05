import time

from backend.app import catalog, chat, config, llm, planner
from backend.app.schemas import Profile

PROFILE = {"budget_ft": 25000, "people": 2, "meals": ["dinner"], "allergies": [], "diet": "any",
           "likes": ["chicken"], "cook_minutes": 30}


def fake_day(day, meal="Chicken rice"):
    return planner.LlmDay(day=day, meal=meal, servings=2, cook_minutes=30, price_per_portion_ft=500,
                          ingredients=[planner.LlmIngredient(name="rice", qty=200, unit="g")])


def fake_plan(ids, qty=1):
    return planner.LlmPlan(days=[fake_day(d) for d in config.DAYS],
                           shopping=[planner.LlmShopping(product_id=i, qty=qty, ingredient="rice") for i in ids],
                           notes=["Reused rice all week."])


def test_health_and_catalog(client):
    r = client.get("/health").json()
    assert r["ok"] and r["products"] == len(catalog.products()) == 287
    assert all(p["category"] == "Zöldség" for p in client.get("/catalog", params={"category": "Zöldség"}).json())


def test_catalog_prompt_is_stable():
    assert catalog.prompt_text() == catalog.prompt_text()
    assert catalog.prompt_text().count("\n") == sum(1 for p in catalog.products().values()
                                                     if p["available"] and p["price_ft"])


def test_chat_returning_user_skips_llm(client):
    r = client.post("/chat", json={"messages": [], "profile": PROFILE}).json()
    assert r["done"] is True and r["profile"]["budget_ft"] == 25000


def test_chat_merges_profile_and_decides_done(client, monkeypatch):
    def fake(**kw):
        assert kw["output"] is chat.LlmTurn
        assert kw["messages"][0]["role"] == "user"
        return chat.LlmTurn(reply="How many people?", asking="people", quick_replies=["1", "2"],
                            profile=chat.LlmProfile(budget_ft=30000, people=None, meals=None, allergies=None,
                                                    diet=None, likes=None, cook_minutes=None))
    monkeypatch.setattr(llm, "parse", fake)
    r = client.post("/chat", json={"messages": [{"role": "user", "content": "30k per week"}]}).json()
    assert r["done"] is False and r["profile"]["budget_ft"] == 30000 and r["quick_replies"] == ["1", "2"]


def test_no_chips_for_multi_answer_questions(client, monkeypatch):
    """A chip sends one answer, so allergies/diet/likes questions must come without chips, even if the model adds some."""
    empty = chat.LlmProfile(budget_ft=None, people=None, meals=None, allergies=None, diet=None, likes=None,
                            cook_minutes=None)
    for asking, expect_chips in [("allergies", False), ("likes", False), ("diet", False),
                                 ("people", True), ("cook_minutes", True)]:
        monkeypatch.setattr(llm, "parse", lambda **kw: chat.LlmTurn(
            reply="?", asking=asking, quick_replies=["A", "B"], profile=empty))
        r = client.post("/chat", json={"messages": [{"role": "user", "content": "hi"}]}).json()
        assert (r["quick_replies"] == ["A", "B"]) is expect_chips, asking


def test_plan_prices_from_catalog_and_drops_bad_ids(client, monkeypatch, cheap_ids):
    ids = cheap_ids[10:16]
    calls = []

    def fake(**kw):
        calls.append(kw)
        return fake_plan(ids + ["not-a-real-id"], qty=2)
    monkeypatch.setattr(llm, "parse", fake)

    plan = client.post("/plan", json={"profile": PROFILE}).json()
    assert len(calls) == 2                       # unknown id -> one repair round
    assert "not in the catalog" in calls[1]["messages"][-1]["content"]
    assert [d["day"] for d in plan["days"]] == config.DAYS
    assert {s["product_id"] for s in plan["shopping"]} == set(ids)

    b = client.post("/basket", json={"profile": PROFILE, "plan": plan}).json()
    expected = sum(round(catalog.get(i)["price_ft"]) * 2 for i in ids)
    assert b["total_ft"] == expected
    assert b["checks"]["under_budget"] and b["saved_ft"] == 25000 - expected
    # per-portion prices are rescaled so the week adds up to the basket
    assert abs(sum(d["price_per_portion_ft"] * d["servings"] for d in plan["days"]) - expected) < 20


def test_over_budget_triggers_repair(client, monkeypatch, cheap_ids):
    expensive = max(catalog.products().values(), key=lambda p: p["price_ft"] if p["available"] else 0)
    answers = [fake_plan([expensive["id"]], qty=100), fake_plan(cheap_ids[20:30])]
    seen = []

    def fake(**kw):
        seen.append(kw["messages"][-1]["content"])
        return answers.pop(0)
    monkeypatch.setattr(llm, "parse", fake)
    plan = client.post("/plan", json={"profile": PROFILE}).json()
    assert "over the 25000 Ft budget" in seen[1]
    assert {s["product_id"] for s in plan["shopping"]} == set(cheap_ids[20:30])


def test_basket_flags_allergens(client):
    nut = next(p for p in catalog.products().values() if "tej" in p["name"].lower().split())
    plan = {"days": [], "shopping": [{"product_id": nut["id"], "qty": 1}]}
    b = client.post("/basket", json={"profile": {**PROFILE, "allergies": ["lactose"]}, "plan": plan}).json()
    assert b["checks"]["allergens_ok"] is False and any("lactose" in n for n in b["notices"])


def test_swap_replaces_one_day(client, monkeypatch, cheap_ids):
    plan = planner._to_plan([fake_day(d) for d in config.DAYS],
                            [planner.LlmShopping(product_id=cheap_ids[30], qty=1, ingredient="rice")], [])
    monkeypatch.setattr(llm, "parse", lambda **kw: planner.LlmSwap(
        day=fake_day("Wed", "Lentil soup"),
        shopping=[planner.LlmShopping(product_id=cheap_ids[31], qty=2, ingredient="lentils")], notes=[]))
    r = client.post("/plan/swap", json={"profile": PROFILE, "plan": plan.model_dump(), "day": "Wed"}).json()
    assert [d["meal"] for d in r["days"]].count("Lentil soup") == 1 and r["days"][2]["meal"] == "Lentil soup"
    assert r["shopping"] == [{"product_id": cheap_ids[31], "qty": 2, "ingredient": "lentils"}]
    assert client.post("/plan/swap", json={"profile": PROFILE, "plan": plan.model_dump(), "day": "Xyz"}).status_code == 400


def test_llm_error_becomes_502(client, monkeypatch):
    def boom(**kw):
        raise llm.LLMError("Claude declined this request")
    monkeypatch.setattr(llm, "parse", boom)
    r = client.post("/plan", json={"profile": PROFILE})
    assert r.status_code == 502 and "declined" in r.json()["detail"]


def test_missing_credentials_become_502_not_500(client, monkeypatch):
    """The SDK raises a bare TypeError when it finds no credentials; a 500 would also lose CORS headers."""
    from types import SimpleNamespace
    from backend.tests.conftest import REAL_PARSE

    def no_auth(**kw):
        raise TypeError('"Could not resolve authentication method. Expected one of api_key, auth_token..."')
    stub = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=no_auth)))
    monkeypatch.setattr(llm, "client", lambda: stub)
    monkeypatch.setattr(llm, "aclient", lambda: stub)     # inside a request the call runs on the event loop
    monkeypatch.setattr(llm, "parse", REAL_PARSE)
    r = client.post("/chat", json={"messages": [{"role": "user", "content": "hi"}]},
                    headers={"Origin": "http://localhost:5500"})
    assert r.status_code == 502 and "ANTHROPIC_API_KEY" in r.json()["detail"]
    assert r.headers["access-control-allow-origin"] == "http://localhost:5500"


def test_stop_closes_the_claude_stream(monkeypatch):
    """Without a server loop (scripts), parse() checks Stop between streamed events, closes the stream, raises."""
    import pytest
    from types import SimpleNamespace
    from backend.tests.conftest import REAL_PARSE
    stopper, seen = llm.Stopper(), {"events": 0, "closed": False, "final": False}

    class FakeStream:
        def __enter__(self): return self
        def __exit__(self, *exc): seen["closed"] = True
        def __iter__(self):
            for _ in range(1000):          # a long answer; the user presses Stop after 3 events
                seen["events"] += 1
                if seen["events"] == 3:
                    stopper.stop()
                yield {"type": "content_block_delta"}
        def get_final_message(self): seen["final"] = True

    stub = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=lambda **kw: FakeStream())))
    monkeypatch.setattr(llm, "client", lambda: stub)
    token = llm.CANCEL.set(stopper)
    try:
        with pytest.raises(llm.Cancelled):
            REAL_PARSE(system="s", messages=[{"role": "user", "content": "hi"}], output=chat.LlmTurn, effort="low")
        with pytest.raises(llm.Cancelled):          # already stopped: no new call at all (planner repair round)
            REAL_PARSE(system="s", messages=[], output=chat.LlmTurn, effort="low")
    finally:
        llm.CANCEL.reset(token)
    assert seen == {"events": 3, "closed": True, "final": False}


def test_disconnect_stops_the_worker_and_returns_499():
    """When the browser goes away (Stop), _cancellable sets the event the worker is waiting on and returns 499."""
    import asyncio
    import threading
    from backend.app import main
    stopped = threading.Event()

    def slow_llm_work():
        ev = llm.CANCEL.get().event
        if ev.wait(5):                     # stands in for a streaming Claude call checking the event
            stopped.set()
            raise llm.Cancelled()
        return "finished"

    class GoneRequest:                       # the browser disconnects after ~0.1 s
        url = type("U", (), {"path": "/plan"})()
        def __init__(self): self.t0 = time.monotonic()
        async def is_disconnected(self): return time.monotonic() - self.t0 > 0.1

    t0 = time.monotonic()
    r = asyncio.run(main._cancellable(GoneRequest(), slow_llm_work, poll=0.02))
    assert r.status_code == 499 and time.monotonic() - t0 < 1
    assert stopped.wait(1)                 # the worker saw the event and stopped
    assert llm.CANCEL.get() is None        # nothing leaks into later requests


def test_stop_cuts_off_a_silent_claude_call(monkeypatch):
    """The real case: Claude sends nothing for seconds (reading the prompt, thinking). Stop must still end the
    call at once: inside a request the call runs on the event loop and is cancelled mid-read."""
    import asyncio
    from types import SimpleNamespace
    from backend.app import main
    from backend.tests.conftest import REAL_PARSE
    seen = {}

    class SilentStream:                    # connected, but no event arrives for a long time
        async def __aenter__(self): seen["open"] = time.monotonic(); return self
        async def __aexit__(self, *exc): seen["closed"] = time.monotonic()
        async def get_final_message(self): await asyncio.sleep(30)

    stub = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=lambda **kw: SilentStream())))
    monkeypatch.setattr(llm, "aclient", lambda: stub)

    def plan_like_work():                  # sync code calling parse() twice, like the planner's repair round
        try:
            REAL_PARSE(system="s", messages=[{"role": "user", "content": "plan"}], output=chat.LlmTurn, effort="low")
        except llm.Cancelled:
            seen["cancelled"] = time.monotonic()
            REAL_PARSE(system="s", messages=[], output=chat.LlmTurn, effort="low")   # must not start a new call

    class GoneRequest:
        url = type("U", (), {"path": "/plan"})()
        def __init__(self): self.t0 = time.monotonic()
        async def is_disconnected(self): return time.monotonic() - self.t0 > 0.2

    async def run():
        r = await main._cancellable(GoneRequest(), plan_like_work, poll=0.02)
        await asyncio.sleep(0.3)           # let the worker finish
        return r
    t0 = time.monotonic()
    r = asyncio.run(run())
    assert r.status_code == 499
    assert seen["closed"] - t0 < 0.5 and seen["cancelled"] - t0 < 0.5    # cut off at once, not after 30 s
    assert seen["open"] < seen["closed"]


def test_no_basehttp_middleware():
    """@app.middleware("http") (BaseHTTPMiddleware) hides client disconnects, which would silently break Stop."""
    from starlette.middleware.base import BaseHTTPMiddleware
    from backend.app import main
    assert not [m for m in main.app.user_middleware if m.cls is BaseHTTPMiddleware]


def test_cors_rejects_other_sites(client):
    pre = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}
    evil = client.options("/approve", headers={"Origin": "https://evil.example", **pre})
    assert "access-control-allow-origin" not in evil.headers
    ok = client.options("/approve", headers={"Origin": "http://localhost:5500", **pre})
    assert ok.headers["access-control-allow-origin"] == "http://localhost:5500"


def test_cross_site_simple_requests_are_refused(client, cheap_ids):
    from backend.app import bot_runner
    body = '{"basket": {"items": [{"product_id": "%s", "name": "x", "qty": 1, "price_ft": 1, "line_total_ft": 1, ' \
           '"url": "u"}], "total_ft": 1, "budget_ft": 1, "saved_ft": 0, "checks": {"under_budget": true, ' \
           '"allergens_ok": true, "min_order_ok": true}}}' % cheap_ids[0]
    jobs_before = len(bot_runner.JOBS)
    # no-cors fetch with a Blob body: no Content-Type, no Origin check by CORS, no preflight
    assert client.post("/approve", content=body).status_code == 415
    # HTML form / text/plain
    assert client.post("/approve", content=body, headers={"Content-Type": "text/plain"}).status_code == 415
    # foreign Origin, even with JSON
    r = client.post("/approve", content=body, headers={"Content-Type": "application/json",
                                                        "Origin": "https://evil.example"})
    assert r.status_code == 403
    assert len(bot_runner.JOBS) == jobs_before                     # the bot never started
    # the real frontend still works
    r = client.post("/approve", content=body, headers={"Content-Type": "application/json",
                                                        "Origin": "http://localhost:5500"})
    assert r.status_code == 200


def test_dns_rebinding_host_refused(client):
    assert client.get("/profile", headers={"Host": "attacker.example:8000"}).status_code == 400
    assert client.get("/profile", headers={"Host": "127.0.0.1:8000"}).status_code == 200


def test_approve_status_history_summary(client, cheap_ids):
    plan = {"days": [], "shopping": [{"product_id": i, "qty": 2} for i in cheap_ids[40:43]]}
    b = client.post("/basket", json={"profile": PROFILE, "plan": plan}).json()
    job = client.post("/approve", json={"basket": b, "plan": plan, "address": "Lehel utca 1"}).json()["job_id"]
    for _ in range(50):
        s = client.get(f"/status/{job}").json()
        if s["done"]:
            break
        time.sleep(0.1)
    assert s["done"] and s["checkout_url"].endswith("wolt-market-lehel") and s["total_ft"] == b["total_ft"]
    assert len(s["lines"]) == 3 + 2 and s["lines"][0].startswith("Opening")

    h = client.get("/history").json()
    assert len(h) == 1 and h[0]["status"] == "in_cart" and h[0]["total_ft"] == b["total_ft"]
    summ = client.get("/summary").json()
    assert summ["orders_total"] == 1 and summ["weeks"][0]["spent_ft"] == b["total_ft"]
    assert client.get("/status/nope").status_code == 404


def test_bot_command_repeats_ids_per_qty():
    from backend.app import bot_runner
    cmd = bot_runner._bot_command(["a", "a", "b"])
    assert cmd[cmd.index("--ids") + 1] == "a,a,b" and cmd[2].endswith("wolt_cart.py")
    assert "--empty-first" in cmd           # the cart is exactly this order, not leftovers from earlier runs


def test_bot_groups_quantities():
    import sys
    sys.path.insert(0, str(config.BOT_DIR))
    import wolt_cart
    assert wolt_cart.group_ids(["a", "a", "b", "a"]) == [("a", 3), ("b", 1)]     # one page visit per product


def _run_fake_bot(job, out):
    from backend.app import bot_runner
    job.proc = type("P", (), {"stdout": iter(l + "\n" for l in out), "wait": lambda self: 0})()
    bot_runner._follow(job)
    bot_runner.JOBS[job.id] = job
    return bot_runner.status(job.id)


def test_bot_reports_what_wolt_really_has(client, cheap_ids):
    """Wolt's cart vs the receipt: a product gone from Wolt is skipped, a changed price and a short quantity are
    flagged, Wolt's own total is reported and saved (that is what the user pays)."""
    from backend.app import bot_runner, db
    same, cheaper, short, gone = cheap_ids[50:54]
    plan = {"days": [], "shopping": [{"product_id": same, "qty": 1}, {"product_id": cheaper, "qty": 2},
                                     {"product_id": short, "qty": 7}, {"product_id": gone, "qty": 1}]}
    b = client.post("/basket", json={"profile": PROFILE, "plan": plan}).json()
    by_id = {it["product_id"]: it for it in b["items"]}
    job = bot_runner.Job(id="job_wolttest", total_ft=b["total_ft"], product_ids=[], items=by_id,
                         receipt_total_ft=b["total_ft"])
    db.add_history(job.id, b, plan, "Lehel utca 1", status="filling")
    p = {i: by_id[i]["price_ft"] for i in by_id}
    new_unit = p[cheaper] - 100                                   # Wolt's price dropped since the scrape
    lines = {same: (1, p[same]), cheaper: (2, new_unit), short: (5, p[short])}   # 2 tomatoes got lost
    wolt_total = sum(q * u for q, u in lines.values())
    out = ["cart at start: 0"]
    for pid, (q, u) in lines.items():
        out += [f"Adding {by_id[pid]['name']}  (1 Ft)...", "  added: Hozzáadás  -> cart now: 1",
                f"RESULT {pid} qty={q} unit_ft={u} line_ft={q * u}"]
    gone_name = by_id[gone]["name"]
    out += [f"Adding {gone_name}  (1 Ft)...", f"Skipping {gone_name} [{gone}]: not available on Wolt right now",
            "Skipped: 1", f"CART units=8 total_ft={wolt_total}  (8 Rendelés megtekintése)",
            "Cart opened, screenshot -> x.png. STOPPING here (no checkout, no payment)."]
    s = _run_fake_bot(job, out)

    assert s["done"] and s["error"] is None
    assert s["total_ft"] == round(wolt_total) and s["receipt_total_ft"] == b["total_ft"]
    assert s["skipped"] == [gone_name.split(",")[0]]
    name = lambda i: by_id[i]["name"].split(",")[0]
    assert s["changes"] == [f"{name(cheaper)}: {bot_runner._ft(new_unit)} each on Wolt (list said {bot_runner._ft(p[cheaper])})",
                            f"{name(short)}: 5 in the cart, 7 ordered"]
    h = next(e for e in db.history() if e["id"] == job.id)
    got = {it["product_id"]: (it["qty"], it["price_ft"], it["line_total_ft"]) for it in h["items"]}
    assert got == {same: (1, p[same], p[same]), cheaper: (2, new_unit, 2 * new_unit), short: (5, p[short], 5 * p[short])}
    assert h["total_ft"] == s["total_ft"] and h["status"] == "in_cart"
    assert {x["product_id"] for x in h["plan"]["shopping"]} == {same, cheaper, short}   # gone left the shopping list


def test_bot_cart_matches_receipt(client, cheap_ids):
    from backend.app import bot_runner, db
    pid = cheap_ids[55]
    plan = {"days": [], "shopping": [{"product_id": pid, "qty": 2}]}
    b = client.post("/basket", json={"profile": PROFILE, "plan": plan}).json()
    it = b["items"][0]
    job = bot_runner.Job(id="job_matchtest", total_ft=b["total_ft"], product_ids=[], items={pid: it},
                         receipt_total_ft=b["total_ft"])
    db.add_history(job.id, b, plan, None, status="filling")
    s = _run_fake_bot(job, ["cart at start: 0", f"Adding 2× {it['name']}  (1 Ft)...", "  added: x",
                            f"RESULT {pid} qty=2 unit_ft={it['price_ft']} line_ft={2 * it['price_ft']}",
                            f"CART units=2 total_ft={b['total_ft']}  (2 …)", "Cart opened, screenshot -> x"])
    assert s["changes"] == [] and s["skipped"] == [] and s["total_ft"] == s["receipt_total_ft"] == b["total_ft"]


def test_huf_parses_wolt_labels():
    import sys
    sys.path.insert(0, str(config.BOT_DIR))
    from wolt_cart import huf
    assert huf("Hozzáadás 1 572,40 Ft") == 1572.4
    assert huf("39 Rendelés megtekintése 27 488,20 Ft") == 27488.2
    assert huf("Hozzáadás 2991,60 Ft 3324 Ft") == 2991.6          # discounted: the first price is the real one
    assert huf("Rendelés frissítése 634 Ft") == 634 and huf("nincs ár") is None


def test_profile_roundtrip(client):
    u = client.get("/profile").json()
    assert u["name"] == "Anna"
    u["name"] = "Roni"
    u["prefs"]["budget_ft"] = 40000
    assert client.put("/profile", json={"user": u}).json()["prefs"]["budget_ft"] == 40000
    assert client.get("/profile").json()["name"] == "Roni"


def test_allergen_rules():
    from backend.app import allergens
    assert allergens.problems({"name": "Tisztított dióbél, 100 g"}, Profile(allergies=["nuts"])) == ["nuts"]
    assert allergens.problems({"name": "Csirkemell filé", "category": "Hús, hal"}, Profile(diet="vegetarian"))
    assert allergens.problems({"name": "Sárgarépa, 500 g"}, Profile(allergies=["nuts", "lactose"], diet="vegan")) == []
