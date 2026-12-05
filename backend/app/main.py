"""DoorBell API. Endpoints follow the contract at the top of frontend/api.js.

Run from the repo root:  uvicorn backend.app.main:app --reload     (docs: http://localhost:8000/docs)"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from . import basket, bot_runner, catalog, chat, config, db, planner
from .llm import LLMError
from .schemas import (ApproveRequest, ApproveResponse, Basket, BasketRequest, ChatRequest, ChatResponse,
                      JobStatus, Plan, PlanRequest, SaveUserRequest, SwapRequest, User)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.conn()
    catalog.products()
    yield
    db.close()


app = FastAPI(title="DoorBell API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["GET", "POST", "PUT"],
                   allow_headers=["Content-Type"])


def _llm_call(fn, *args):
    try:
        return fn(*args)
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
def post_chat(req: ChatRequest):
    return _llm_call(chat.reply, req)


@app.post("/plan", response_model=Plan)
def post_plan(req: PlanRequest):
    return _llm_call(planner.make_plan, req.profile)


@app.post("/plan/swap", response_model=Plan)
def post_swap(req: SwapRequest):
    if req.day not in [d.day for d in req.plan.days]:
        raise HTTPException(status_code=400, detail=f"day {req.day!r} is not in the plan")
    return _llm_call(planner.swap_day, req.profile, req.plan, req.day)


@app.post("/basket", response_model=Basket)
def post_basket(req: BasketRequest):
    plan = req.plan
    if not plan.shopping and plan.days:     # plan made elsewhere (e.g. the frontend mock): pick products now
        plan = _llm_call(planner.shopping_for, req.profile, plan)
    return basket.price(req.profile, plan)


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
