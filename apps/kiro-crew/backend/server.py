"""Kiro Crew app backend for Zoom Backlog.

Serves the Zoom Backlog page through the gateway's reverse proxy
(``/apps/zoom-backlog/api/*`` arrives here as ``/api/*``). It is stdlib-only on
purpose: Kiro Crew copies the app into its data home and runs this file on the
gateway's own Python.

It reads products, plans, items and sources from a running Zoom Backlog server
through that server's own HTTP API (``backlog.py``), the same API the viewer, the
groomer CLI and the Crew agent use, so every surface shows the same backlog. From
the page a person can create a product, add meeting material and undo a change. Every other change
is made by the agent (with evidence, one undoable change per decision) or in Zoom
Backlog's own viewer. When a groom ends, the bell says so (``grooming.py``).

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
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from backlog import ApiError, BacklogServer, Follower, View, all_items
from crew_bell import Bell
from grooming import Passes
from stored import set_aside

APP_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = APP_ROOT / "data"
MAX_SKEW_SECONDS = 60
MAX_BODY_BYTES = 8 * 1024 * 1024
DRAIN_LIMIT_BYTES = 32 * 1024 * 1024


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
        raise ApiError(422, "invalid_url", "Write where the Zoom Backlog server runs, such as http://127.0.0.1:5190.")
    text = value.strip()
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ApiError(422, "invalid_url", "An address starts with http:// or https:// and names a machine, such as http://127.0.0.1:5190.")
    if parts.username is not None or parts.password is not None:
        raise ApiError(422, "invalid_url", "The address must not hold a user name or a password.")
    if parts.path not in ("", "/") or parts.query or parts.fragment:
        raise ApiError(422, "invalid_url", "Write only the machine and the port, such as http://127.0.0.1:5190, with nothing after them.")
    try:
        parts.port
    except ValueError:
        raise ApiError(422, "invalid_url", "The port, the number at the end, goes up to 65535.") from None
    return f"{parts.scheme}://{parts.netloc.lower()}"


def saved_url(data_dir: Path) -> str | None:
    """The server's address; None when none was saved, or the file holds none that can be used."""
    path = data_dir / "config.json"
    if not path.is_file():
        return None
    try:
        return parse_backlog_url(json.loads(path.read_text(encoding="utf-8"))["backlog_url"])
    except (ValueError, KeyError, TypeError, ApiError) as error:
        set_aside(path, error)
        return None


def parse_object(body: bytes) -> dict:
    try:
        payload = json.loads(body.decode("utf-8") or "null")
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ApiError(400, "invalid_json", OUTDATED, "the body is not valid JSON") from None
    if not isinstance(payload, dict):
        raise ApiError(422, "invalid_body", OUTDATED, "the body must be a JSON object")
    return payload


# The page never sends such a request, unless it is older than this file.
OUTDATED = "This page and the app do not fit together. Reload the page."


def save_config(data_dir: Path, body: bytes) -> None:
    config = {"backlog_url": parse_backlog_url(parse_object(body).get("backlog_url"))}
    data_dir.mkdir(parents=True, exist_ok=True)
    staged = data_dir / "config.json.tmp"
    staged.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    os.replace(staged, data_dir / "config.json")


# ── Routes ──────────────────────────────────────────────────────────────────


def route(method: str, path: str, body: bytes, data_dir: Path, follower: Follower) -> object:
    match (method, [unquote(part) for part in path.split("/") if part]):
        case ("GET", ["api", "status"]):
            return status(follower.view if follower.view.base == saved_url(data_dir) else follower.poll())
        case ("PUT", ["api", "config"]):
            save_config(data_dir, body)
            return status(follower.poll())
        case ("GET", ["api", "products"]):
            return follower.fresh().summaries
        case ("POST", ["api", "products"]):
            wanted = parse_object(body)
            added = BacklogServer(followed(follower.fresh(), meant_for(wanted)).base).add_product(wanted.get("name"), wanted.get("vision"))
            follower.poll()  # so that the page's next read shows it
            return {"id": added}
        case ("GET", ["api", "items"]):
            return all_items(follower.fresh())
        case ("GET", ["api", "products", product]):
            view = known(follower, product)
            return {**view.states[product], "server": view.base}
        case ("GET", ["api", "products", product, "sources", source]):
            return BacklogServer(known(follower, product).base).get(product, "sources", source)
        case ("POST", ["api", "products", product, "sources"]):
            source = parse_source(body)
            added = BacklogServer(known(follower, product, meant_for(source)).base).add_source(product, source)
            follower.poll()  # so that the page's next read shows it
            return {"id": added}
        case ("POST", ["api", "products", product, "changes", seq, "undo"]):
            undoing = BacklogServer(known(follower, product, meant_for(parse_object(body))).base).undo(product, seq)
            follower.poll()
            return {"seq": undoing}
    raise ApiError(404, "no_such_route", OUTDATED, f"{method} {path}")


def meant_for(payload: dict) -> str:
    """The server a person was looking at when they pressed: a write goes there or nowhere."""
    server = payload.get("server")
    if not isinstance(server, str) or not server:
        raise ApiError(422, "invalid_body", OUTDATED, "server must name the Zoom Backlog server this is meant for")
    return server


def followed(view: View, server: str) -> View:
    if server != view.base:
        raise ApiError(409, "server_changed", f"This was meant for {server}, and the page now follows {view.base}. Nothing was changed.")
    return view


def known(follower: Follower, product: str, server: str | None = None) -> View:
    """The backlog, when it has this product and, for a write, is the one of ``server``. The server
    would refuse an unknown product while its material is still on the way, and close the connection on it."""
    for read in (follower.fresh, follower.poll):  # the product may have been made this second
        view = read() if server is None else followed(read(), server)
        if product in (view.states or {}):
            return view
    raise ApiError(404, "not_found", "This product is not there any more.", f"unknown product {product}")


def status(view: View) -> dict:
    """What the page asks for every few seconds: is the server there, and has anything changed."""
    return {
        "backlog_url": view.base,
        "online": view.summaries is not None and view.error is None,
        "error": view.error.message if view.error else None,
        "detail": view.error.detail if view.error else None,
        "stack": stack_page() if view.error else None,
        "version": view.version,
        "read_at": view.read_at,
        "products": len(view.summaries or []),
    }


def stack_page() -> str | None:
    """The page of the installed Stack app, which can start the server; None when it is not there."""
    for installed in APP_ROOT.parent.glob("*/installed.json"):
        try:
            app = json.loads(installed.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if app.get("displayName") == "Stack" and app.get("enabled") is True:
            return f"/apps/{app['name']}"
    return None


def parse_source(body: bytes) -> dict:
    source = parse_object(body)
    for name in ("kind", "title", "occurredOn", "text"):
        if not isinstance(source.get(name), str) or not source[name].strip():
            raise ApiError(422, "invalid_body", OUTDATED, f"{name} must be a non-empty string")
    return source


class Handler(BaseHTTPRequestHandler):
    data_dir: Path = DATA_DIR
    follower: Follower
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
            self._send(400, {"code": "bad_request", "error": OUTDATED, "detail": "bad Content-Length"})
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
            self._send(413, {"code": "body_too_large", "error": "That is more than 8 MB of text. Split it in two.", "detail": None})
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
            self._send(401, {"code": "unauthenticated", "error": OUTDATED, "detail": "invalid proxy signature"})
            return
        try:
            payload = route(method, target.path, body, self.data_dir, self.follower)
        except ApiError as error:
            self._send(error.status, {"code": error.code, "error": error.message, "detail": error.detail})
            return
        except (OSError, ValueError) as error:
            self._send(500, {
                "code": "internal_error", "error": "Zoom Backlog's part in the dashboard stumbled over this. Try again.",
                "detail": f"{type(error).__name__}: {error}"})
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
    passes = Passes(DATA_DIR / "told.json", Bell().ring)
    Handler.follower = Follower(lambda: saved_url(DATA_DIR), passes.see)
    threading.Thread(target=Handler.follower.follow, daemon=True).start()
    server = Server(("127.0.0.1", port), Handler)
    print(f"zoom-backlog app backend on 127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
