"""DoorBell API. Endpoints follow the contract at the top of frontend/api.js.

Run from the repo root:  uvicorn backend.app.main:app --reload     (docs: http://localhost:8000/docs)"""
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers

from . import basket, bot_runner, catalog, chat, config, db, llm, planner
from .llm import Cancelled, LLMError

log = logging.getLogger("uvicorn.error")
from .schemas import (ApproveRequest, ApproveResponse, Basket, BasketRequest, ChatRequest, ChatResponse,
                      JobStatus, Plan, PlanRequest, SaveUserRequest, SwapRequest, User)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.conn()
    catalog.products()
    yield
    db.close()


app = FastAPI(title="DoorBell API", version="0.1.0", lifespan=lifespan)


# The API has no login, so cross-site requests must be stopped on the server, not only by CORS:
# browsers send some POSTs without a preflight ("simple" requests: no-cors fetch, HTML forms). Current FastAPI
# already refuses non-JSON bodies with a 422, but we state the rule here instead of relying on that: requiring
# application/json forces a preflight, which CORS refuses for other sites; the Origin check refuses them outright.
# Plain ASGI, not @app.middleware("http"): Starlette's BaseHTTPMiddleware hides the client's disconnect from the
# endpoint, and _cancellable needs to see it to stop Claude when the user presses Stop.
class CsrfGuard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] in ("POST", "PUT", "PATCH", "DELETE"):
            headers = Headers(scope=scope)
            origin = headers.get("origin")
            if origin and "*" not in config.CORS_ORIGINS and origin not in config.CORS_ORIGINS:
                return await JSONResponse({"detail": "origin not allowed"}, status_code=403)(scope, receive, send)
            ctype = headers.get("content-type", "").split(";")[0].strip().lower()
            if ctype != "application/json":
                return await JSONResponse({"detail": "Content-Type must be application/json"},
                                          status_code=415)(scope, receive, send)
        await self.app(scope, receive, send)


app.add_middleware(CsrfGuard)                                                    # innermost, as before
app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.ALLOWED_HOSTS)   # DNS rebinding
# added last = outermost, so even rejected responses carry CORS headers for the allowed frontend
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["GET", "POST", "PUT"],
                   allow_headers=["Content-Type"])


STOPPED = 499       # "client closed request": the user pressed Stop; nobody reads this response


def _swallow(task: asyncio.Future):
    if not task.cancelled():
        task.exception()            # mark it retrieved: the client is gone, there is no one to tell


async def _cancellable(request: Request, fn, *args, poll: float = 0.25):
    """Run a slow, Claude-backed `fn` in a worker thread, and stop it if the browser disconnects.

    The frontend's Stop button aborts the fetch, which closes the connection. We notice that here and stop the
    request's Stopper: its Claude call (running on this loop, see llm.Stopper) is cancelled mid-read, the
    connection to Claude closes and generation stops; the worker gets Cancelled. A plain sync endpoint would keep
    Claude busy until the answer was done."""
    stopper = llm.Stopper(asyncio.get_running_loop())

    def work():
        token = llm.CANCEL.set(stopper)     # set and reset inside the thread: worker threads are reused
        try:
            return fn(*args)
        except Cancelled:
            log.info("%s stopped by the user", request.url.path)
            raise
        finally:
            llm.CANCEL.reset(token)

    task = asyncio.ensure_future(run_in_threadpool(work))
    while not task.done():
        await asyncio.wait({task}, timeout=poll)
        if not task.done() and await request.is_disconnected():
            stopper.stop()
            task.add_done_callback(_swallow)     # it ends on its own within a moment; don't hold the response
            return JSONResponse({"detail": "cancelled"}, status_code=STOPPED)
    try:
        return task.result()
    except Cancelled:
        return JSONResponse({"detail": "cancelled"}, status_code=STOPPED)
    except LLMError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


@app.get("/health")
def health():
    return {"ok": True, "model": config.MODEL, "bot": config.BOT_MODE, "products": len(catalog.products())}


@app.get("/catalog")
def get_catalog(category: str | None = None, q: str | None = None):
    return catalog.search(category, q)


# ── chat → plan → basket ──
@app.post("/chat", response_model=ChatResponse)
async def post_chat(req: ChatRequest, request: Request):
    return await _cancellable(request, chat.reply, req)


@app.post("/plan", response_model=Plan)
async def post_plan(req: PlanRequest, request: Request):
    return await _cancellable(request, planner.make_plan, req.profile)


@app.post("/plan/swap", response_model=Plan)
async def post_swap(req: SwapRequest, request: Request):
    if req.day not in [d.day for d in req.plan.days]:
        raise HTTPException(status_code=400, detail=f"day {req.day!r} is not in the plan")
    return await _cancellable(request, planner.swap_day, req.profile, req.plan, req.day)


def _basket(req: BasketRequest):
    plan = req.plan
    if not plan.shopping and plan.days:     # plan made elsewhere (e.g. the frontend mock): pick products now
        plan = planner.shopping_for(req.profile, plan)
    return basket.price(req.profile, plan)


@app.post("/basket", response_model=Basket)
async def post_basket(req: BasketRequest, request: Request):
    return await _cancellable(request, _basket, req)


# ── cart bot ──
@app.post("/approve", response_model=ApproveResponse)
def post_approve(req: ApproveRequest):
    if not req.basket.items:
        raise HTTPException(status_code=400, detail="the basket is empty")
    unknown = [i.product_id for i in req.basket.items if catalog.get(i.product_id) is None]
    if unknown:
        raise HTTPException(status_code=400, detail=f"unknown product ids: {', '.join(unknown)}")
    job = bot_runner.start(req.basket.model_dump(), req.plan.model_dump() if req.plan else None, req.address)
    return ApproveResponse(job_id=job.id)


@app.get("/status/{job_id}", response_model=JobStatus)
def get_status(job_id: str):
    s = bot_runner.status(job_id)
    if s is None:
        raise HTTPException(status_code=404, detail="unknown job")
    return s


# ── account (single demo user) ──
@app.get("/profile", response_model=User)
def get_profile():
    return db.get_user()


@app.put("/profile", response_model=User)
def put_profile(req: SaveUserRequest):
    return db.put_user(req.user)


@app.get("/history")
def get_history():
    return db.history()


@app.get("/summary")
def get_summary():
    return db.summary()
