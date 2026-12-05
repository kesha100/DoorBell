"""Thin wrapper around the Claude API: one structured-output call."""
from typing import TypeVar

import anthropic
from pydantic import BaseModel

from . import config

T = TypeVar("T", bound=BaseModel)
_client: anthropic.Anthropic | None = None


# Models that accept server-side refusal fallbacks. Haiku 5.5 has none: sending `fallbacks` to it is an error.
FALLBACK_MODELS = {"claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}


class LLMError(RuntimeError):
    pass


def client() -> anthropic.Anthropic:
    # Credentials: ANTHROPIC_API_KEY from .env, or an `ant auth login` profile.
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def parse(*, system: list[dict] | str, messages: list[dict], output: type[T], effort: str,
          max_tokens: int = 16000) -> T:
    """Ask Claude for JSON that matches the Pydantic model `output` and return the validated object."""
    extra = {}
    if config.MODEL in FALLBACK_MODELS:
        # if a safety classifier declines, the API retries on a fallback model in the same call
        extra = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
    try:
        resp = client().beta.messages.parse(
            model=config.MODEL,
            max_tokens=max_tokens,
            system=system,
            messages=messages,
            output_format=output,
            output_config={"effort": effort},
            **extra,
        )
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
