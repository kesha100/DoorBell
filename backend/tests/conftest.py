import pytest
from fastapi.testclient import TestClient

from backend.app import catalog, config, db, llm

REAL_PARSE = llm.parse   # kept for tests that exercise the wrapper itself (with a stub client)


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    """Fresh SQLite file and a simulated bot for every test; no real Claude calls."""
    db.close()
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "BOT_MODE", "fake")

    def no_network(**kw):
        raise AssertionError("tests must mock llm.parse")
    monkeypatch.setattr(llm, "parse", no_network)
    yield
    db.close()


@pytest.fixture
def client():
    from backend.app.main import app
    with TestClient(app, base_url="http://localhost") as c:   # Host must pass TrustedHostMiddleware
        yield c


@pytest.fixture
def cheap_ids():
    """A few real, available catalog ids, cheapest first."""
    ps = sorted((p for p in catalog.products().values() if p["available"] and p["price_ft"]),
                key=lambda p: p["price_ft"])
    return [p["id"] for p in ps]
