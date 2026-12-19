"""Kiro Crew app backend for Zoom Backlog.

Serves the Zoom Backlog page through the gateway's reverse proxy
(``/apps/zoom-backlog/api/*`` arrives here as ``/api/*``). It is stdlib-only on
purpose: Kiro Crew copies the app into its data home and runs this file on the
gateway's own Python.

It reads products, plans, items and sources from a running Zoom Backlog server
through that server's own HTTP API, the same API the viewer, the groomer CLI and
the Crew agent use, so every surface shows the same backlog. It only reads: the
backlog is changed by the agent (with evidence, one undoable change per
decision) or in Zoom Backlog's own viewer.

Every ``/api`` request must carry a valid gateway proxy signature
(``X-KiroCrew-Proxy``); only ``/health`` answers unsigned.

The one setting, the Zoom Backlog server's URL, lives in ``data/config.json``
next to this app (``data/`` survives app updates). There is no default: where the
server runs is the deployment's business, not this source's.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

APP_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = APP_ROOT / "data"
MAX_SKEW_SECONDS = 60
MAX_BODY_BYTES = 64 * 1024
DRAIN_LIMIT_BYTES = 1024 * 1024
UPSTREAM_TIMEOUT_SECONDS = 15


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


# ── Proxy authentication ────────────────────────────────────────────────────


def verify_proxy_signature(
    header: str, *, method: str, target: str, body: bytes, secret: str, now: float
) -> bool:
    """Check the gateway's ``X-KiroCrew-Proxy`` HMAC; fail closed on anything odd.

    The gateway signs ``timestamp:METHOD:/api/path[?query]:sha256(body)`` with the
    app secret, over the request-target exactly as it went on the wire.
    """
    if not secret or ":" not in header:
        return False
    timestamp, _, signature = header.partition(":")
    if not timestamp.isdigit() or not signature:
        return False
    if abs(now - int(timestamp)) > MAX_SKEW_SECONDS:
        return False
    body_hash = hashlib.sha256(body).hexdigest()
    message = f"{timestamp}:{method}:{target}:{body_hash}"
    expected = hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode("utf-8", "surrogatepass"))


# ── Settings ────────────────────────────────────────────────────────────────


def parse_backlog_url(value: object) -> str:
    """The Zoom Backlog server's origin, such as ``http://127.0.0.1:5190``."""
    if not isinstance(value, str) or not value.strip():
        raise ApiError(422, "invalid_url", "backlog_url must be the Zoom Backlog server's URL, like http://127.0.0.1:5190")
    text = value.strip()
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ApiError(422, "invalid_url", f"backlog_url {text!r} must start with http:// or https:// and name a host")
    if parts.username is not None or parts.password is not None:
        raise ApiError(422, "invalid_url", "backlog_url must not carry a user name or password")
    if parts.path not in ("", "/") or parts.query or parts.fragment:
        raise ApiError(422, "invalid_url", f"backlog_url {text!r} must be just the server's origin, with no path or query")
    try:
        parts.port
    except ValueError:
        raise ApiError(422, "invalid_url", f"backlog_url {text!r} has a bad port") from None
    return f"{parts.scheme}://{parts.netloc.lower()}"


def load_config(data_dir: Path) -> dict:
    path = data_dir / "config.json"
    if not path.is_file():
        return {"backlog_url": None}
    stored = json.loads(path.read_text(encoding="utf-8"))
    url = stored.get("backlog_url") if isinstance(stored, dict) else None
    return {"backlog_url": url if isinstance(url, str) and url else None}


def save_config(data_dir: Path, body: bytes) -> dict:
    try:
        payload = json.loads(body.decode("utf-8") or "null")
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ApiError(400, "invalid_json", "body is not valid JSON") from None
    if not isinstance(payload, dict):
        raise ApiError(422, "invalid_body", "body must be an object like {\"backlog_url\": \"http://127.0.0.1:5190\"}")
    config = {"backlog_url": parse_backlog_url(payload.get("backlog_url"))}
    data_dir.mkdir(parents=True, exist_ok=True)
    staged = data_dir / "config.json.tmp"
    staged.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    os.replace(staged, data_dir / "config.json")
    return config


# ── Zoom Backlog server ─────────────────────────────────────────────────────


def upstream_get(base: str, path: str) -> object:
    """GET ``base + path`` from the Zoom Backlog server and return its JSON."""
    request = urllib.request.Request(base + path, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=UPSTREAM_TIMEOUT_SECONDS) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        reason = _error_reason(error.read())
        if error.code in (404, 422):
            raise ApiError(error.code, "not_found" if error.code == 404 else "refused", reason or f"{error.code} from {base}") from None
        raise ApiError(502, "upstream_error", f"{base} answered {error.code}: {reason or error.reason}") from None
    except (urllib.error.URLError, OSError) as error:
        cause = getattr(error, "reason", error)
        raise ApiError(502, "upstream_unreachable", _unreachable_text(base, cause)) from None
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ApiError(502, "upstream_error", f"{base} did not answer with JSON: is it a Zoom Backlog server?") from None


def _unreachable_text(base: str, cause: object) -> str:
    """Why nothing came back from ``base``, in words for the person reading the page."""
    if isinstance(cause, ConnectionRefusedError):
        return f"The Zoom Backlog server is not running at {base}. Start it, then press Refresh."
    if isinstance(cause, TimeoutError):
        return f"The Zoom Backlog server at {base} did not answer in time. Press Refresh to try again."
    return f"The Zoom Backlog server at {base} cannot be reached. Check its address in Settings."


def _error_reason(raw: bytes) -> str:
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return ""
    return body.get("error", "") if isinstance(body, dict) and isinstance(body.get("error"), str) else ""


# ── Routes ──────────────────────────────────────────────────────────────────


def route(method: str, path: str, body: bytes, data_dir: Path) -> object:
    segments = [unquote(part) for part in path.split("/") if part]
    if segments[:1] != ["api"]:
        raise ApiError(404, "not_found", path)
    rest = segments[1:]

    if rest == ["config"]:
        if method == "GET":
            return load_config(data_dir)
        if method == "PUT":
            return save_config(data_dir, body)
        raise ApiError(405, "method_not_allowed", f"{method} {path}")

    if rest[:1] == ["products"] and len(rest) in (1, 2, 4) and (len(rest) != 4 or rest[2] == "sources"):
        if method != "GET":
            raise ApiError(405, "method_not_allowed", f"{method} {path}: this page only reads; change the backlog through the agent")
        base = load_config(data_dir)["backlog_url"]
        if base is None:
            raise ApiError(409, "not_configured", "set the Zoom Backlog server URL in Settings first")
        upstream_path = "/api/" + "/".join(quote(part, safe="") for part in rest)
        return upstream_get(base, upstream_path)

    raise ApiError(404, "not_found", path)


class Handler(BaseHTTPRequestHandler):
    data_dir: Path = DATA_DIR
    app_name = os.environ.get("KIROCREW_APP_NAME", "zoom-backlog")

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def _dispatch(self, method: str) -> None:
        target = urlsplit(self.path)
        if method == "GET" and target.path == "/health":
            self._send(200, {"status": "ok", "app": self.app_name})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._send(400, {"code": "bad_request", "error": "bad Content-Length"})
            return
        if length > MAX_BODY_BYTES:
            # Read (a bounded amount of) the body first: answering before the client has finished
            # sending makes the close a reset, and the caller sees a broken connection instead of 413.
            remaining = min(length, DRAIN_LIMIT_BYTES)
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 64 * 1024))
                if not chunk:
                    break
                remaining -= len(chunk)
            self.close_connection = True
            self._send(413, {"code": "body_too_large", "error": "request body too large"})
            return
        body = self.rfile.read(length) if length > 0 else b""
        if not verify_proxy_signature(
            self.headers.get("X-KiroCrew-Proxy", ""),
            method=method,
            target=self.path,
            body=body,
            secret=os.environ.get("KIROCREW_PROXY_SECRET", ""),
            now=time.time(),
        ):
            self._send(401, {"code": "unauthenticated", "error": "invalid proxy signature"})
            return
        try:
            payload = route(method, target.path, body, self.data_dir)
        except ApiError as error:
            self._send(error.status, {"code": error.code, "error": error.message})
            return
        except (OSError, ValueError) as error:
            self._send(500, {"code": "internal_error", "error": str(error)})
            return
        self._send(200, payload)

    def _send(self, status: int, payload: object) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def log_message(self, *args) -> None:
        pass


class Server(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets a second copy bind a live port; Kiro Crew
    # detects port collisions by the child failing its bind, so allow it to fail.
    allow_reuse_address = not sys.platform.startswith("win")
    daemon_threads = True


def main() -> None:
    port = int(os.environ["PORT"])
    server = Server(("127.0.0.1", port), Handler)
    print(f"zoom-backlog app backend on 127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
