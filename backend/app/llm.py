"""Thin wrapper around the OpenAI API (Responses API): one structured-output call."""
import re
from typing import TypeVar

import openai
from pydantic import BaseModel

from . import config

T = TypeVar("T", bound=BaseModel)
_client: openai.OpenAI | None = None

NO_KEY = "OpenAI API: no valid key (set OPENAI_API_KEY in .env)"


class LLMError(RuntimeError):
    pass


def client() -> openai.OpenAI:
    # reads OPENAI_API_KEY (loaded from .env by config)
    global _client
    if _client is None:
        _client = openai.OpenAI()
    return _client


def is_reasoning_model(model: str) -> bool:
    """`reasoning.effort` is only accepted by reasoning models (gpt-5 family, o-series)."""
    return bool(re.match(r"^(gpt-5|o\d)", model))


def parse(*, system: str, messages: list[dict], output: type[T], effort: str, max_tokens: int = 32000) -> T:
    """Ask the model for JSON matching the Pydantic model `output` (strict structured output)."""
    kwargs = dict(
        model=config.MODEL,
        instructions=system,               # long, stable text first -> OpenAI caches the prefix automatically
        input=messages,
        text_format=output,
        max_output_tokens=max_tokens,      # includes reasoning tokens on reasoning models
        prompt_cache_key=f"doorbell-{output.__name__}",
    )
    if is_reasoning_model(config.MODEL):
        kwargs["reasoning"] = {"effort": effort}
    try:
        resp = client().responses.parse(**kwargs)
    except openai.AuthenticationError as e:
        raise LLMError(NO_KEY) from e
    except openai.RateLimitError as e:
        raise LLMError("OpenAI API: rate limited or out of quota, try again later") from e
    except openai.NotFoundError as e:
        raise LLMError(f"OpenAI API: model {config.MODEL!r} not available to this key (set DOORBELL_MODEL)") from e
    except openai.APIStatusError as e:
        raise LLMError(f"OpenAI API error {e.status_code}: {e.message}") from e
    except openai.APIConnectionError as e:
        raise LLMError("OpenAI API: network error") from e
    except openai.OpenAIError as e:        # e.g. no key at all: raised when the client is created
        raise LLMError(NO_KEY if "api_key" in str(e) else f"OpenAI API: {e}") from e

    if resp.status == "incomplete":
        reason = getattr(resp.incomplete_details, "reason", None)
        if reason == "content_filter":
            raise LLMError("The model declined this request")
        raise LLMError(f"The model's answer was cut off ({reason})")
    for item in resp.output:
        for part in getattr(item, "content", None) or []:
            if getattr(part, "type", None) == "refusal":
                raise LLMError(f"The model declined: {part.refusal}")
    if resp.output_parsed is None:
        raise LLMError("The model returned no structured output")
    return resp.output_parsed
