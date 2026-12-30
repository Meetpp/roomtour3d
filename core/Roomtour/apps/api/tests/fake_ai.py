"""A local server that answers like the AI companies, so that no test leaves this machine."""

import json
import threading
import time
from dataclasses import dataclass, field, replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from app.ai_client import COMPANIES

KEY = "fake-key-of-the-tests-123456"


@dataclass
class Reply:
    text: str = "{}"
    status: int = 200
    delay: float = 0


@dataclass
class Asked:
    path: str
    headers: dict[str, str]
    body: dict | None


@dataclass
class FakeAi:
    address: str = ""
    replies: list[Reply] = field(default_factory=lambda: [Reply()])  # The last one repeats.
    lists: dict[str, tuple[int, dict]] = field(default_factory=dict)  # by path
    asked: list[Asked] = field(default_factory=list)

    @property
    def questions(self) -> list[Asked]:
        return [request for request in self.asked if request.body is not None]

    def use_for(self, monkeypatch, *companies: str) -> None:
        """Send the questions of these companies here."""
        paths = {"groq": "/openai/v1", "openai": "/v1", "cerebras": "/v1"}
        for name in companies or COMPANIES:
            address = self.address + paths.get(name, "")
            monkeypatch.setitem(COMPANIES, name, replace(COMPANIES[name], base_url=address))


def _answer(path: str, reply: Reply) -> dict:
    if reply.status != 200:
        # The real services can repeat the key too.
        return {"error": {"message": f"Wrong: {KEY}", "code": reply.status, "status": "X", "type": "x"}}
    if "generateContent" in path:
        parts = {"role": "model", "parts": [{"text": reply.text}]}
        return {"candidates": [{"content": parts, "finishReason": "STOP"}]}
    if path.endswith("/messages"):
        return {
            "id": "m", "type": "message", "role": "assistant", "model": "m", "stop_reason": "end_turn",
            "stop_sequence": None, "content": [{"type": "text", "text": reply.text}],
            "usage": {"input_tokens": 1, "output_tokens": 1},
        }  # fmt: skip
    message = {"role": "assistant", "content": reply.text}
    return {
        "id": "c", "object": "chat.completion", "created": 1, "model": "m",
        "choices": [{"index": 0, "finish_reason": "stop", "message": message}],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
    }  # fmt: skip


def start() -> tuple[FakeAi, ThreadingHTTPServer]:
    fake = FakeAi()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def _send(self, status: int, answer: dict) -> None:
            data = json.dumps(answer).encode()
            try:
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except OSError:
                pass  # The client stopped waiting.

        def _headers(self) -> dict[str, str]:
            return {name.lower(): value for name, value in self.headers.items()}

        def do_GET(self):
            fake.asked.append(Asked(self.path, self._headers(), None))
            self._send(*fake.lists.get(self.path.split("?")[0], (404, {"error": {"message": KEY}})))

        def do_POST(self):
            data = self.rfile.read(int(self.headers.get("content-length", 0)))
            try:
                body = json.loads(data)
            except ValueError:
                body = {}
            fake.asked.append(Asked(self.path, self._headers(), body))
            reply = fake.replies.pop(0) if len(fake.replies) > 1 else fake.replies[0]
            time.sleep(reply.delay)
            self._send(reply.status, _answer(self.path, reply))

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    fake.address = f"http://127.0.0.1:{server.server_port}"
    threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
    return fake, server
