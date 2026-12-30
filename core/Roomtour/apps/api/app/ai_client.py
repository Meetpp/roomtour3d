"""Asks an AI company one question with pictures, through LangChain, and gets its live list of models.

The address of each company is fixed here. Without `base_url`, the packages take it from the
environment, and then a wrong setting could send a key to a different server.
An error of a company can repeat the key. So this file never logs an error and never passes one on.
"""

import base64
import json
import logging
import re
import time
from dataclasses import dataclass, replace
from typing import Any, Literal, TypeVar
from urllib.parse import urljoin

import httpx
from langchain_anthropic import ChatAnthropic
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_openai import ChatOpenAI
from langsmith import tracing_context
from PIL import Image
from pydantic import BaseModel, SecretStr, ValidationError

from app.plan_files import to_jpeg

logger = logging.getLogger("uvicorn.error")

LIST_TIMEOUT = 15  # seconds
MODEL_ID = r"^[A-Za-z0-9][\w.:/@-]{0,119}$"
WRONG_FORMAT = "The answer had the wrong format"
TOO_LATE = "No answer in time"
BUSY_WAITS = (2, 6, 15)  # seconds before we ask a busy service again
KEY_FAILED = {401, 402, 403, 429}  # refused, no credit, or too many requests: a different key can work


@dataclass(frozen=True)
class Company:
    name: str
    maker: str
    package: Literal["google", "openai", "anthropic"]
    base_url: str
    pictures: int  # the most pictures in one question


COMPANIES: dict[str, Company] = {
    "gemini": Company("Gemini", "Google", "google", "https://generativelanguage.googleapis.com", 20),
    "groq": Company("Groq", "Groq", "openai", "https://api.groq.com/openai/v1", 3),
    "claude": Company("Claude", "Anthropic", "anthropic", "https://api.anthropic.com", 20),
    "openai": Company("ChatGPT", "OpenAI", "openai", "https://api.openai.com/v1", 20),
    # Its docs do not tell the limit, so we use the smallest one.
    "cerebras": Company("Cerebras", "Cerebras", "openai", "https://api.cerebras.ai/v1", 3),
}


@dataclass(frozen=True)
class ChosenAi:
    company: str
    model: str
    key: SecretStr
    spare: SecretStr | None = None  # Used when the first key fails.


class AiError(Exception):
    """The text is a short reason for the Room Tour 3D admin. No other person may see it."""


class ModelInfo(BaseModel):
    id: str
    label: str


class ModelList(BaseModel):
    models: list[ModelInfo]
    # True: the company told us which models read pictures, and the list has only those.
    imageChecked: bool


Answer = TypeVar("Answer", bound=BaseModel)


def _reason_of_status(status: int) -> str:
    if status in (401, 403):
        return "Key refused"
    if status >= 500:
        return "The service does not answer"
    return {
        402: "No credit left",
        404: "This model does not exist any more",
        429: "Too many requests, or no credit left",
    }.get(status, "The service refused the question")


# --- The live list of models. LangChain has no way to get it ---


class _GoogleModel(BaseModel):
    name: str
    displayName: str | None = None
    supportedGenerationMethods: list[str] = []


class _GoogleList(BaseModel):
    models: list[_GoogleModel]


class _Can(BaseModel):
    supported: bool = False


class _Capabilities(BaseModel):
    image_input: _Can | None = None  # Claude
    vision: bool = False  # Cerebras


class _Model(BaseModel):
    id: str
    display_name: str | None = None
    capabilities: _Capabilities | None = None


class _List(BaseModel):
    data: list[_Model]


def _get(url: str, headers: dict[str, str], answer: type[Answer]) -> Answer:
    try:
        response = httpx.get(url, headers=headers, timeout=LIST_TIMEOUT)
        if response.status_code == 400:
            raise AiError("Key refused")  # There is nothing else in the question.
        if response.status_code != 200:
            raise AiError(_reason_of_status(response.status_code))
        return answer.model_validate_json(response.content)
    except httpx.TimeoutException:
        raise AiError(TOO_LATE) from None
    except httpx.HTTPError:
        raise AiError("No connection") from None
    except ValidationError:
        raise AiError(WRONG_FORMAT) from None


def list_models(company: str, key: SecretStr) -> ModelList:
    """What the company offers now. It also proves that the key works."""
    base, secret = COMPANIES[company].base_url, key.get_secret_value()
    checked = False
    if company == "gemini":
        found = _get(f"{base}/v1beta/models?pageSize=1000", {"x-goog-api-key": secret}, _GoogleList)
        models = [
            ModelInfo(id=model.name.removeprefix("models/"), label=model.displayName or model.name)
            for model in found.models
            if "generateContent" in model.supportedGenerationMethods
        ]
    elif company == "claude":
        headers = {"x-api-key": secret, "anthropic-version": "2023-06-01"}
        rows = _get(f"{base}/v1/models?limit=1000", headers, _List).data
        rows = [row for row in rows if row.capabilities and (row.capabilities.image_input or _Can()).supported]
        models, checked = [ModelInfo(id=row.id, label=row.display_name or row.id) for row in rows], True
    else:
        rows = _get(f"{base}/models", {"Authorization": f"Bearer {secret}"}, _List).data
        if company == "cerebras":
            try:
                public = _get(urljoin(base, "/public/v1/models"), {}, _List).data
                can_see = {row.id for row in public if row.capabilities and row.capabilities.vision}
                rows, checked = [row for row in rows if row.id in can_see], True
            except AiError:
                pass  # Without it, the test of the model decides.
        models = [ModelInfo(id=row.id, label=row.id) for row in rows]
    models = [model for model in models if re.match(MODEL_ID + r"\Z", model.id)]
    return ModelList(models=sorted(models, key=lambda model: model.label.lower()), imageChecked=checked)


# --- One question ---


def chat_model(ai: ChosenAi, timeout: float) -> BaseChatModel:
    """The LangChain model. It never repeats a question by itself: `ask` counts the calls."""
    company = COMPANIES[ai.company]
    common: dict[str, Any] = dict(model=ai.model, api_key=ai.key, base_url=company.base_url, timeout=timeout)
    if company.package == "google":
        return ChatGoogleGenerativeAI(**common, max_retries=1)  # Here 1 means one call.
    if company.package == "anthropic":
        return ChatAnthropic(**common, max_retries=0, max_tokens=32000)
    return ChatOpenAI(**common, max_retries=0)


def _picture(image: Image.Image) -> dict:
    data = base64.standard_b64encode(to_jpeg(image)).decode()
    return {"type": "image", "base64": data, "mime_type": "image/jpeg"}


def _status(error: Exception) -> int | None:
    """Each package keeps the status in its own place."""
    for status in (getattr(error, "status_code", None), getattr(error.__cause__, "code", None)):
        if isinstance(status, int):
            return status
    return None


def ask(
    ai: ChosenAi, system: str, content: list[str | Image.Image], answer: type[Answer], deadline: float
) -> Answer:
    """The answer in the format of `answer`, or AiError. At most 3 calls, one more with the spare key, and one after each of BUSY_WAITS."""
    company = COMPANIES[ai.company]
    parts = [{"type": "text", "text": part} if isinstance(part, str) else _picture(part) for part in content]
    method, wrong_formats, waits = "json_schema", 0, list(BUSY_WAITS)

    def failed(reason: str) -> AiError:
        logger.warning("AI %s, %s: %s", ai.company, ai.model, reason)
        return AiError(reason)

    while True:
        left = deadline - time.monotonic()
        if left <= 0:
            raise failed(TOO_LATE)
        text = system
        if method == "json_mode":
            schema = json.dumps(answer.model_json_schema())
            text += f"\n\nAnswer with one JSON object that fits this JSON schema:\n{schema}"
        reason = None
        try:
            # LangSmith would send the plan of a customer to one more company.
            with tracing_context(enabled=False):
                result = (
                    chat_model(ai, left)
                    .with_structured_output(answer, method=method, include_raw=True)
                    .invoke([SystemMessage(text), HumanMessage(parts)])
                )
            if result["parsed"] is not None:
                usage = getattr(result["raw"], "usage_metadata", None) or {}
                logger.info(
                    "AI %s, %s: %s in, %s out tokens",
                    ai.company, ai.model, usage.get("input_tokens"), usage.get("output_tokens"),
                )  # fmt: skip
                return result["parsed"]
        except Exception as error:
            status, name = _status(error), type(error).__name__
            if status == 400 and company.package == "openai" and method == "json_schema":
                method = "json_mode"  # Some models take no schema together with a picture.
                continue
            # Google also answers 400 for a wrong key.
            if ai.spare and (status in KEY_FAILED or status == 400 and company.package == "google"):
                logger.warning("AI %s, %s: the first key failed, so we use the spare key", ai.company, ai.model)
                ai = replace(ai, key=ai.spare, spare=None)
                continue
            # A busy service mostly answers again after some seconds.
            if status is not None and status >= 500 and waits and time.monotonic() + waits[0] < deadline:
                logger.warning("AI %s, %s: status %s, so we ask again", ai.company, ai.model, status)
                time.sleep(waits.pop(0))
                continue
            if status is not None:
                reason = _reason_of_status(status)
            elif "Timeout" in name:
                reason = TOO_LATE
            elif "Connect" in name or type(error).__module__.startswith("httpx"):
                reason = "No connection"
            else:
                logger.warning("AI %s, %s: no usable answer, %s", ai.company, ai.model, name)
        if reason:
            raise failed(reason)
        wrong_formats += 1
        if wrong_formats == 2:
            raise failed(WRONG_FORMAT)
