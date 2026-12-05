"""Thin wrapper around the Claude API: one structured-output call, which the user can stop."""
import asyncio
import concurrent.futures
import threading
from contextvars import ContextVar
from typing import TypeVar

import anthropic
import anyio.from_thread
from pydantic import BaseModel

from . import config

T = TypeVar("T", bound=BaseModel)
_client: anthropic.Anthropic | None = None
_aclient: anthropic.AsyncAnthropic | None = None


# Models that accept server-side refusal fallbacks. Haiku 5.5 has none: sending `fallbacks` to it is an error.
FALLBACK_MODELS = {"claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}


class LLMError(RuntimeError):
    pass


class Cancelled(Exception):
    """The user stopped the request; not an error to report."""


class Stopper:
    """One per request (main._cancellable). stop() ends the request's Claude call at once.

    A thread blocked reading a socket can't be interrupted, and Claude can be silent for seconds (reading the
    catalog prompt, thinking). So inside a request the call runs on the server's event loop instead, as an
    asyncio task that stop() cancels: the pending read is interrupted, the connection closes, Claude stops."""

    def __init__(self, loop: asyncio.AbstractEventLoop | None = None):
        self.loop = loop                    # None: no server loop (scripts, tests): stop between streamed events
        self.event = threading.Event()
        self._tasks: set[asyncio.Task] = set()

    def stopped(self) -> bool:
        return self.event.is_set()

    def stop(self):                         # called on the event loop
        self.event.set()
        for t in list(self._tasks):
            t.cancel()


# the Stopper of the request being served, set in its worker thread by main._cancellable
CANCEL: ContextVar[Stopper | None] = ContextVar("doorbell_cancel", default=None)


def _check_cancel():
    s = CANCEL.get()
    if s is not None and s.stopped():
        raise Cancelled()


def client() -> anthropic.Anthropic:
    # Credentials: ANTHROPIC_API_KEY from .env, or an `ant auth login` profile.
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def aclient() -> anthropic.AsyncAnthropic:
    global _aclient
    if _aclient is None:
        _aclient = anthropic.AsyncAnthropic()
    return _aclient


async def _stream_on_loop(stopper: Stopper, kwargs: dict):
    task = asyncio.current_task()
    stopper._tasks.add(task)
    try:
        if stopper.stopped():               # stopped before this call began (e.g. the planner's repair round)
            raise Cancelled()
        async with aclient().beta.messages.stream(**kwargs) as stream:
            return await stream.get_final_message()
    finally:
        stopper._tasks.discard(task)


def _stream_in_thread(kwargs: dict):
    with client().beta.messages.stream(**kwargs) as stream:
        for _ in stream:
            _check_cancel()                 # leaving the `with` closes the connection
        return stream.get_final_message()


def _call(kwargs: dict):
    stopper = CANCEL.get()
    if stopper is None or stopper.loop is None:
        return _stream_in_thread(kwargs)
    try:                                    # we are in the request's worker thread; run the call on the loop
        return anyio.from_thread.run(_stream_on_loop, stopper, kwargs)
    except (asyncio.CancelledError, concurrent.futures.CancelledError):
        raise Cancelled() from None


def parse(*, system: list[dict] | str, messages: list[dict], output: type[T], effort: str,
          max_tokens: int = 16000) -> T:
    """Ask Claude for JSON that matches the Pydantic model `output` and return the validated object."""
    extra = {}
    if config.MODEL in FALLBACK_MODELS:
        # if a safety classifier declines, the API retries on a fallback model in the same call
        extra = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
    _check_cancel()                 # e.g. the planner's repair round after a Stop: don't start another call
    try:
        # streaming only so the call can be stopped part-way; the result is the same parsed message as .parse()
        resp = _call(dict(model=config.MODEL, max_tokens=max_tokens, system=system, messages=messages,
                          output_format=output, output_config={"effort": effort}, **extra))
    except anthropic.AuthenticationError as e:
        raise LLMError("Claude API: no valid credentials (set ANTHROPIC_API_KEY in .env or run `ant auth login`)") from e
    except anthropic.RateLimitError as e:
        raise LLMError("Claude API: rate limited, try again in a moment") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"Claude API error {e.status_code}: {e.message}") from e
    except anthropic.APIConnectionError as e:
        raise LLMError("Claude API: network error") from e
    except anthropic.AnthropicError as e:
        raise LLMError(f"Claude API: {e}") from e
    except TypeError as e:
        # the SDK raises a plain TypeError when it finds no credentials at all
        if "authentication" in str(e):
            raise LLMError("Claude API: no credentials (set ANTHROPIC_API_KEY in .env or run `ant auth login`)") from e
        raise

    if resp.stop_reason == "refusal":
        raise LLMError("Claude declined this request")
    if resp.stop_reason == "max_tokens":
        raise LLMError("Claude's answer was cut off (max_tokens)")
    if resp.parsed_output is None:
        raise LLMError("Claude returned no structured output")
    return resp.parsed_output
