"""Security rules for the whole API. main.py calls setup_security() once.

A costly endpoint (upload, AI) also needs the stricter limit. The order of the
decorators and the `request` parameter are both required:

    @router.post("/plans")
    @costly_limit
    def create_plan(request: Request, ...): ...
"""

import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from limits import parse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.account_rules import USER_ERROR
from app.config import settings
from app.pagination import EXPOSED as PAGE_HEADERS

logger = logging.getLogger("uvicorn.error")

TOO_LARGE = f"The request is too large. The limit is {settings.max_body_mb} MB."
TOO_MANY = "Too many requests. Wait a minute and try again."
SERVER_ERROR = "Something went wrong on the server. Try again."

# The counters are in memory, so each server process counts on its own.
limiter = Limiter(key_func=get_remote_address)
costly_limit = limiter.shared_limit(settings.rate_limit_costly, scope="costly")
sign_in_limit = limiter.shared_limit(lambda: settings.rate_limit_sign_in, scope="sign-in")

# For each email, from all IP addresses together.
WRONG_PASSWORDS = parse("10/15 minutes")
EMAILS = parse("3/15 minutes")
# For each person, for 2FA. A correct password does not reset them.
CODES = parse("5/15 minutes")
CODE_EMAILS = parse("5/15 minutes")


def count_login(email: str) -> None:
    """Refuse a login after too many wrong passwords. Call it before the password check.

    It counts before the check, so many requests at the same time do not get past it.
    An unknown email counts too, so the answer does not show which accounts exist.
    """
    if not limiter.limiter.hit(WRONG_PASSWORDS, "login", email):
        raise HTTPException(429, "Too many wrong passwords. Try again in 15 minutes.")


def count_email(email: str) -> None:
    """Refuse too many emails to one address. An unknown address counts too."""
    if not limiter.limiter.hit(EMAILS, "email", email):
        raise HTTPException(429, "Too many requests for this email. Try again in 15 minutes.")


def count_code(user_id: str) -> None:
    """Refuse a code after too many wrong ones. Call it before the check, like count_login."""
    if not limiter.limiter.hit(CODES, "code", user_id):
        raise HTTPException(429, "Too many wrong codes. Try again in 15 minutes.")


def code_worked(user_id: str) -> None:
    """A used code proves the mailbox, so its email no longer counts either."""
    limiter.limiter.clear(CODES, "code", user_id)
    limiter.limiter.clear(CODE_EMAILS, "code-email", user_id)


def count_code_email(user_id: str) -> None:
    # After too many wrong codes, a new code could not be used. So send none.
    if not limiter.limiter.test(CODES, "code", user_id):
        raise HTTPException(429, "Too many wrong codes. Try again in 15 minutes.")
    if not limiter.limiter.hit(CODE_EMAILS, "code-email", user_id):
        raise HTTPException(429, "We sent too many codes. Try again in 15 minutes.")


def login_worked(email: str) -> None:
    limiter.limiter.clear(WRONG_PASSWORDS, "login", email)


def _error(status: int, message: str, headers: dict[str, str] | None = None) -> JSONResponse:
    """Every error has the body of the API contract."""
    return JSONResponse({"message": message}, status_code=status, headers=headers)


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                headers["Referrer-Policy"] = "no-referrer"
                headers.setdefault("Cache-Control", "no-store")
                # The docs pages load scripts, so this policy would break them.
                # They exist only in development.
                if settings.is_production or scope["path"] not in ("/docs", "/redoc"):
                    headers["Content-Security-Policy"] = (
                        "default-src 'none'; frame-ancestors 'none'"
                    )
                if settings.is_production:
                    headers["Strict-Transport-Security"] = "max-age=31536000"
            await send(message)

        await self.app(scope, receive, send_with_headers)


class CatchErrorsMiddleware:
    """Turn a crash into a safe 500.

    An exception handler for Exception runs outside CORS, so the browser would
    report a CORS error instead of the message. This runs inside CORS.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        started = False

        async def track_start(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, track_start)
        except Exception:
            if started:
                raise
            logger.exception("Unhandled error on %s %s", scope["method"], scope["path"])
            await _error(500, SERVER_ERROR)(scope, receive, send)


class RateLimitMiddleware:
    """The limit for all endpoints together.

    Do not replace this with SlowAPIMiddleware. It does not find the routes of
    an included router in this FastAPI version, and then it limits nothing.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.limit = parse(settings.rate_limit)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            address = get_remote_address(Request(scope))
            if not limiter.limiter.hit(self.limit, "all", address):
                return await _error(429, TOO_MANY, {"Retry-After": "60"})(scope, receive, send)
        await self.app(scope, receive, send)


class BodySizeLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.max_bytes = settings.max_body_mb * 1024 * 1024

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        length = Request(scope).headers.get("content-length", "")
        if length.isdecimal() and int(length) > self.max_bytes:
            return await _error(413, TOO_LARGE)(scope, receive, send)

        # A chunked request has no Content-Length, so count the bytes too.
        received = 0

        async def counted_receive() -> Message:
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > self.max_bytes:
                raise HTTPException(413, TOO_LARGE)
            return message

        await self.app(scope, counted_receive, send)


class OriginCheckMiddleware:
    """Refuse a change that a browser sends from another web site.

    The sign-in cookie goes with every request, so CORS alone is not enough.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in ("GET", "HEAD", "OPTIONS"):
            origin = Request(scope).headers.get("origin")
            if origin and origin not in settings.cors_origin_list:
                return await _error(403, "This address is not allowed.")(scope, receive, send)
        await self.app(scope, receive, send)


async def _on_http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    return _error(exc.status_code, str(exc.detail), exc.headers)


# The words for the fields of the account forms. A field that is not here shows its own name.
FIELD_WORDS = {
    "name": "the name",
    "email": "the email address",
    "password": "the password",
    "current_password": "the old password",
    "code": "the code",
    "role": "the role",
    "reason": "the reason",
    "city": "the city",
    "country": "the country",
    "phone": "the phone number",
    "kind": "the type of business",
    "project_count": "the number of projects",
    "has_architect": "if you have your own architect",
    "business.name": "your business name",
    "business.city": "the city",
    "business.country": "the country",
    "business.phone": "the phone number",
    "business.kind": "the type of business",
    "business.project_count": "the number of projects",
    "business.has_architect": "if you have your own architect",
}


def _sentence(error: dict, words: str) -> str:
    if error["type"] == "string_too_short" and "password" in words:
        return f"Use at least {error['ctx']['min_length']} characters for {words}."
    if error["type"] in ("missing", "string_too_short"):
        return f"Enter {words}."
    return f"Check {words}."


async def _on_wrong_input(request: Request, exc: RequestValidationError) -> JSONResponse:
    for error in exc.errors():
        # /projects/new: for the person it is the same as a project that does not exist (app/access.py).
        if error["loc"] == ("path", "project_id"):
            return _error(404, "We cannot find this project.")
    # Say what to correct, but never send the values back.
    sentences: list[str] = []
    fields = set()
    for error in exc.errors():
        name = ".".join(str(part) for part in error["loc"][1:])
        if error["type"] == USER_ERROR:
            sentences.append(error["msg"])
        elif name in FIELD_WORDS and error["type"] != "extra_forbidden":
            sentences.append(_sentence(error, FIELD_WORDS[name]))
        elif name and error["type"] != "json_invalid":  # Its location is a character position.
            fields.add(name)
    if fields:
        sentences.append(f"Check these fields: {', '.join(sorted(fields))}")
    return _error(400, " ".join(dict.fromkeys(sentences)) or "The input is not correct.")


async def _on_rate_limit(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    return _error(429, TOO_MANY, {"Retry-After": "60"})


def setup_security(app: FastAPI) -> None:
    app.state.limiter = limiter
    app.add_exception_handler(StarletteHTTPException, _on_http_error)
    app.add_exception_handler(RequestValidationError, _on_wrong_input)
    app.add_exception_handler(RateLimitExceeded, _on_rate_limit)

    # The last one added runs first. CORS stays outside the rules that can
    # refuse a request, so the browser can read the error message.
    app.add_middleware(CatchErrorsMiddleware)
    app.add_middleware(BodySizeLimitMiddleware)
    app.add_middleware(OriginCheckMiddleware)
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_host_list)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        # True, because sign-in uses a cookie.
        allow_credentials=True,
        allow_headers=["Content-Type"],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        # The page numbers of a list (app/pagination.py), for a browser on another origin.
        expose_headers=PAGE_HEADERS,
    )
    app.add_middleware(SecurityHeadersMiddleware)
