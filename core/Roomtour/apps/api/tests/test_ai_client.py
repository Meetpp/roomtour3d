"""The questions to the AI companies, through LangChain, against a local server."""

import json
import logging
import time
import traceback

import langsmith.utils
import pytest
from PIL import Image
from pydantic import BaseModel, SecretStr

from app.ai_client import COMPANIES, AiError, ChosenAi, ask, list_models
from tests import fake_ai
from tests.fake_ai import KEY, Reply

THREE = ["gemini", "groq", "claude"]  # one for each LangChain package


class Answer(BaseModel):
    rooms: list[str]


GOOD = Reply('{"rooms": ["Kitchen"]}')


@pytest.fixture(autouse=True)
def empty_database():
    """These tests need no tables."""


@pytest.fixture
def fake(monkeypatch):
    server_state, server = fake_ai.start()
    server_state.use_for(monkeypatch)
    monkeypatch.setattr("app.ai_client.BUSY_WAITS", (0, 0, 0))
    yield server_state
    server.shutdown()
    server.server_close()


def question(company: str, seconds: float = 20) -> Answer:
    ai = ChosenAi(company, "model-1", SecretStr(KEY))
    content = ["Read it.", Image.new("RGB", (20, 10), "white")]
    return ask(ai, "You read plans.", content, Answer, time.monotonic() + seconds)


def reason_of(company: str, seconds: float = 20) -> str:
    with pytest.raises(AiError) as error:
        question(company, seconds)
    return str(error.value)


# --- The lists of models ---


def ids(company: str) -> list[str]:
    return [model.id for model in list_models(company, SecretStr(KEY)).models]


def test_gemini_list_keeps_only_models_that_generate_content(fake):
    fake.lists["/v1beta/models"] = 200, {"models": [
        {"name": "models/gemini-a", "displayName": "Gemini A", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/embed", "displayName": "Embed", "supportedGenerationMethods": ["embedContent"]},
    ]}  # fmt: skip
    answer = list_models("gemini", SecretStr(KEY))
    assert [(model.id, model.label) for model in answer.models] == [("gemini-a", "Gemini A")]
    assert answer.imageChecked is False and fake.asked[0].headers["x-goog-api-key"] == KEY


def test_claude_list_keeps_only_models_that_see_pictures(fake):
    fake.lists["/v1/models"] = 200, {"data": [
        {"id": "sees", "display_name": "Sees", "capabilities": {"image_input": {"supported": True}}},
        {"id": "blind", "display_name": "Blind", "capabilities": {"image_input": {"supported": False}}},
        {"id": "unknown", "display_name": "Unknown", "capabilities": None},
    ]}  # fmt: skip
    answer = list_models("claude", SecretStr(KEY))
    assert [(model.id, model.label) for model in answer.models] == [("sees", "Sees")] and answer.imageChecked
    assert fake.asked[0].headers["x-api-key"] == KEY


def test_cerebras_list_uses_the_public_list(fake):
    fake.lists["/v1/models"] = 200, {"data": [{"id": "sees"}, {"id": "blind"}, {"id": "not-public"}]}
    fake.lists["/public/v1/models"] = 200, {"data": [
        {"id": "sees", "capabilities": {"vision": True}}, {"id": "blind", "capabilities": {"vision": False}},
    ]}  # fmt: skip
    answer = list_models("cerebras", SecretStr(KEY))
    assert [model.id for model in answer.models] == ["sees"] and answer.imageChecked
    assert KEY not in str(fake.asked[1].headers)  # The public list needs no key, so it gets none.

    fake.lists["/public/v1/models"] = 500, {}
    answer = list_models("cerebras", SecretStr(KEY))
    assert [model.id for model in answer.models] == ["blind", "not-public", "sees"] and not answer.imageChecked


@pytest.mark.parametrize(("company", "path"), [("groq", "/openai/v1/models"), ("openai", "/v1/models")])
def test_groq_and_openai_list_all_sorted_by_id(fake, company, path):
    fake.lists[path] = 200, {"data": [{"id": "b"}, {"id": "org/a"}, {"id": "a"}, {"id": "bad id\n"}]}
    assert ids(company) == ["a", "b", "org/a"]
    assert list_models(company, SecretStr(KEY)).imageChecked is False
    assert fake.asked[0].headers["authorization"] == f"Bearer {KEY}"


@pytest.mark.parametrize(
    ("status", "body", "reason"),
    [(400, {}, "Key refused"), (401, {}, "Key refused"), (403, {}, "Key refused"),
     (429, {}, "Too many requests, or no credit left"), (503, {}, "The service does not answer"),
     (200, {"other": 1}, "The answer had the wrong format")],
)  # fmt: skip
def test_reasons_of_a_list(fake, status, body, reason):
    fake.lists["/openai/v1/models"] = status, body
    with pytest.raises(AiError) as error:
        list_models("groq", SecretStr(KEY))
    assert str(error.value) == reason and error.value.__cause__ is None


# --- One question ---


@pytest.mark.parametrize("company", THREE)
def test_ask_sends_the_picture_and_the_schema(fake, company):
    fake.replies = [GOOD]
    assert question(company) == Answer(rooms=["Kitchen"])
    sent = json.dumps(fake.questions[0].body)
    assert "You read plans." in sent and "Read it." in sent and "image/jpeg" in sent
    assert '"rooms"' in sent and '"type": "array"' in sent and len(fake.questions) == 1


REASONS = [
    (400, "The service refused the question"),
    (401, "Key refused"),
    (402, "No credit left"),
    (403, "Key refused"),
    (404, "This model does not exist any more"),
    (429, "Too many requests, or no credit left"),
    (500, "The service does not answer"),
    (503, "The service does not answer"),
]


@pytest.mark.parametrize("company", THREE)
@pytest.mark.parametrize(("status", "reason"), REASONS)
def test_reasons(fake, company, status, reason, caplog):
    caplog.set_level(logging.DEBUG, "uvicorn.error")
    fake.replies = [Reply(status=status)]
    with pytest.raises(AiError) as error:
        question(company)
    assert str(error.value) == reason
    # The answer of the service repeats the key.
    shown = "".join(traceback.format_exception(error.value))
    assert KEY not in shown and KEY not in caplog.text and error.value.__cause__ is None
    assert len(fake.questions) == (4 if status >= 500 else 2 if status == 400 and company == "groq" else 1)


@pytest.mark.parametrize("company", THREE)
def test_no_answer_in_time(fake, company):
    fake.replies = [Reply(GOOD.text, delay=3)]
    started = time.monotonic()
    assert reason_of(company, seconds=0.6) == "No answer in time"
    assert time.monotonic() - started < 2.5


@pytest.mark.parametrize("company", THREE)
def test_a_busy_service_gets_the_question_again(fake, company):
    fake.replies = [Reply(status=503), Reply(status=500), GOOD]
    assert question(company) == Answer(rooms=["Kitchen"]) and len(fake.questions) == 3


def test_no_wait_that_ends_after_the_deadline(fake, monkeypatch):
    monkeypatch.setattr("app.ai_client.BUSY_WAITS", (60,))
    fake.replies = [Reply(status=503)]
    assert reason_of("groq", seconds=5) == "The service does not answer" and len(fake.questions) == 1


def test_no_question_after_the_deadline(fake):
    assert reason_of("groq", seconds=-1) == "No answer in time" and fake.asked == []


@pytest.mark.parametrize("company", THREE)
def test_no_connection(fake, monkeypatch, company):
    fake.address = "http://127.0.0.1:1"
    fake.use_for(monkeypatch, company)
    assert reason_of(company) == "No connection"


def test_schema_refused_then_plain_json(fake):
    fake.replies = [Reply(status=400), GOOD]
    assert question("groq") == Answer(rooms=["Kitchen"])
    first, second = (request.body for request in fake.questions)
    assert first["response_format"]["type"] == "json_schema"
    assert second["response_format"] == {"type": "json_object"}
    assert '"rooms"' in second["messages"][0]["content"]


@pytest.mark.parametrize("company", THREE)
def test_one_more_try_after_a_wrong_format(fake, company):
    fake.replies = [Reply('{"rooms": 5}'), GOOD]
    assert question(company) == Answer(rooms=["Kitchen"])


@pytest.mark.parametrize("company", THREE)
def test_wrong_format_two_times(fake, company):
    fake.replies = [Reply('{"rooms": 5}')]
    assert reason_of(company) == "The answer had the wrong format" and len(fake.questions) == 2


# --- What must never happen ---


@pytest.mark.parametrize("company", list(COMPANIES))
def test_the_environment_cannot_change_the_address(fake, monkeypatch, company):
    other, server = fake_ai.start()
    for name in ("ANTHROPIC_BASE_URL", "OPENAI_BASE_URL", "OPENAI_API_BASE", "GOOGLE_GEMINI_BASE_URL"):
        monkeypatch.setenv(name, other.address)
    fake.replies = [GOOD]
    question(company)
    server.shutdown()
    assert other.asked == [] and len(fake.questions) == 1


def test_the_real_addresses_are_fixed():
    assert {name: company.base_url for name, company in COMPANIES.items()} == {
        "gemini": "https://generativelanguage.googleapis.com",
        "groq": "https://api.groq.com/openai/v1",
        "claude": "https://api.anthropic.com",
        "openai": "https://api.openai.com/v1",
        "cerebras": "https://api.cerebras.ai/v1",
    }


def test_tracing_stays_off(fake, monkeypatch):
    tracer, server = fake_ai.start()
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    monkeypatch.setenv("LANGSMITH_API_KEY", "fake")
    monkeypatch.setenv("LANGSMITH_ENDPOINT", tracer.address)
    langsmith.utils.get_env_var.cache_clear()
    fake.replies = [GOOD]
    question("groq")
    time.sleep(1.5)  # Traces leave in the background.
    server.shutdown()
    langsmith.utils.get_env_var.cache_clear()
    assert tracer.asked == []


# --- The spare key ---

SPARE = "spare-key-of-the-tests-654321"


def keys_used(fake) -> list[str]:
    return [next(key for key in (KEY, SPARE) if key in str(request.headers)) for request in fake.questions]


def question_with_spare(company: str) -> Answer:
    ai = ChosenAi(company, "model-1", SecretStr(KEY), SecretStr(SPARE))
    return ask(ai, "You read plans.", ["Read it."], Answer, time.monotonic() + 20)


@pytest.mark.parametrize("company", THREE)
@pytest.mark.parametrize("status", [401, 402, 403, 429])
def test_a_key_that_fails_then_the_spare_key(fake, company, status):
    fake.replies = [Reply(status=status), GOOD]
    assert question_with_spare(company) == Answer(rooms=["Kitchen"])
    assert keys_used(fake) == [KEY, SPARE]


def test_gemini_says_400_for_a_wrong_key(fake):
    fake.replies = [Reply(status=400), GOOD]
    assert question_with_spare("gemini") == Answer(rooms=["Kitchen"]) and keys_used(fake) == [KEY, SPARE]


def test_both_keys_fail(fake, caplog):
    fake.replies = [Reply(status=429), Reply(status=401)]
    with pytest.raises(AiError, match="Key refused"):
        question_with_spare("gemini")
    assert keys_used(fake) == [KEY, SPARE] and SPARE not in caplog.text and KEY not in caplog.text


@pytest.mark.parametrize("status", [404, 500])
def test_another_key_does_not_help(fake, status):
    fake.replies = [Reply(status=status)]
    with pytest.raises(AiError):
        question_with_spare("groq")
    assert set(keys_used(fake)) == {KEY}
