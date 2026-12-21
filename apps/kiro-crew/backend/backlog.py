"""The Zoom Backlog server as this app knows it: its HTTP API, and the backlog as last read.

``BacklogServer`` makes the calls. ``Follower`` keeps the last good read of every product and
renews it every few seconds, so that an open page follows changes, a server that stops
leaves the last read on screen, and a groom that ends is noticed while no page is open.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from typing import Callable
from urllib.parse import quote

from mask import clean, mask

POLL_SECONDS = 3
POLL_TIMEOUT_SECONDS = 5
CALL_TIMEOUT_SECONDS = 15
FRESH_SECONDS = 1


class ApiError(Exception):
    """``message`` is for the person: what did not work and what to do. ``detail`` is the raw reason, when there is one.
    Both are masked here, once for the page and the agent's command."""

    def __init__(self, status: int, code: str, message: str, detail: str | None = None):
        super().__init__(clean(message))
        self.status = status
        self.code = code
        self.message = clean(message)
        self.detail = detail and clean(detail)


# ── The server's API ────────────────────────────────────────────────────────


class BacklogServer:
    def __init__(self, base: str):
        self.base = base

    def get(self, *path: str, timeout: float = CALL_TIMEOUT_SECONDS) -> object:
        return self._call("GET", path, None, {}, timeout)

    def add_source(self, product: str, source: dict) -> str:
        """Adds meeting material the way the server's own viewer uploads it; the new source's id."""
        boundary = uuid.uuid4().hex
        parts = [(f'name="{name}"', source[name]) for name in ("kind", "title", "occurredOn")]
        parts.append(('name="file"; filename="material.txt"', source["text"]))  # .txt: every line is stored as it is
        body = "".join(f"--{boundary}\r\nContent-Disposition: form-data; {head}\r\n\r\n{value}\r\n" for head, value in parts)
        change = self._call("POST", (product, "sources"), f"{body}--{boundary}--\r\n".encode(),
                            {"Content-Type": f"multipart/form-data; boundary={boundary}"}, CALL_TIMEOUT_SECONDS)
        return next(op["source"]["id"] for op in change["ops"] if op["op"] == "source.add")

    def add_product(self, name: object, vision: object) -> str:
        """Creates a product; its id. The server says itself what is missing or taken."""
        body = json.dumps({"name": name, "vision": vision}).encode()
        return self._call("POST", (), body, {"Content-Type": "application/json"}, CALL_TIMEOUT_SECONDS)["id"]

    def undo(self, product: str, seq: str) -> int:
        return self._call("POST", (product, "changes", seq, "undo"), b"", {}, CALL_TIMEOUT_SECONDS)["seq"]

    def _call(self, method: str, path: tuple[str, ...], body: bytes | None, headers: dict, timeout: float) -> object:
        url = "/".join([f"{self.base}/api/products", *(quote(part, safe="") for part in path)])
        request = urllib.request.Request(url, data=body, method=method, headers={"Accept": "application/json", **headers})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read()
        except urllib.error.HTTPError as error:
            reason = _error_reason(error.read())
            words = next((words for status, known, words in REFUSALS if status == error.code and re.fullmatch(known, reason)), None)
            if words:
                raise ApiError(error.code, "not_found" if error.code == 404 else "refused", words.format(reason=reason)) from None
            raw_reason = f"{self.base} answered {error.code}: {reason or error.reason}"
            if reason and error.code in (409, 413, 422):
                raise ApiError(error.code, "refused", REFUSED, raw_reason) from None
            raise ApiError(502, "upstream_error", BROKEN, raw_reason) from None
        except (urllib.error.URLError, OSError) as error:
            cause = getattr(error, "reason", error)
            raise ApiError(502, "upstream_unreachable", _unreachable_text(cause), f"{self.base}: {cause}") from None
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(502, "upstream_error", STRANGER, f"{self.base} did not answer with JSON") from None


# What the server is known to refuse, as it words that, and what the person reads. Any other reason is a raw one: it may
# come from a program that is no Zoom Backlog at all, so it is never shown as advice.
REFUSALS = (
    (404, r"unknown product .+", "This product is not there any more."),
    (404, r"unknown source .+", "This source is not there any more."),
    (404, r"no change .+ in .+", "This change is not there any more."),
    (409, r"There is already a product called “.+”\. Give this one another name\.", "{reason}"),
    (409, r"change \d+ was already undone by change \d+", "It was undone already."),
    (409, r"(?s).+; re-read the product", "What it changed was changed again since. Undo the later change first."),
    (413, r"request body too large", "That is more text than the server takes. Split it in two."),
    (422, r"Give the product a name\.|Say in a sentence what the product is for\.", "{reason}"),
    (422, r"change \d+ only adds or grooms sources; that cannot be undone", "It only added or groomed material. That cannot be undone."),
    (422, r"title must be a non-empty string", "Give it a title."),
    (422, r"occurredOn must be a real YYYY-MM-DD date .+", "Give it a real date."),
    (422, r"the text is empty: nothing to add", "The text is empty, so there is nothing to add."),
)
REFUSED = "The Zoom Backlog server refused this, and nothing was changed."
BROKEN = "Something answers at its address, but with an error. Restart the Zoom Backlog server, or check the address in Settings."
STRANGER = "What answers at its address is not a Zoom Backlog server. Check the address in Settings."


def _unreachable_text(cause: object) -> str:
    """Why nothing came back from the server, and what to do, in words for the person reading the page."""
    if isinstance(cause, ConnectionRefusedError):
        return "Nothing is running at its address. Start the Zoom Backlog server, or check the address in Settings."
    if isinstance(cause, TimeoutError):
        return "It did not answer in time. It may be busy: wait a moment, or restart it."
    return "Its address cannot be reached from here. Check it in Settings."


def _error_reason(raw: bytes) -> str:
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return ""
    return body.get("error", "") if isinstance(body, dict) and isinstance(body.get("error"), str) else ""


# ── The backlog as last read ────────────────────────────────────────────────


@dataclass(frozen=True)
class View:
    """One whole read of the backlog. Replaced, never changed, so any thread may read it."""

    base: str | None
    summaries: list[dict] | None = None  # None until the first read that worked
    states: dict[str, dict] | None = None
    version: str = ""
    read_at: str | None = None  # when that read was made
    error: ApiError | None = None


class Follower:
    """``base`` says where the server is now (None: no address saved); ``follow`` hands every good read to ``seen``."""

    def __init__(self, base: Callable[[], str | None], seen: Callable[[str, dict[str, dict]], None]):
        self._base = base
        self._seen = seen
        self._lock = threading.Lock()
        self._read_at = float("-inf")
        self.view = View(base=None)

    def follow(self) -> None:
        while True:
            try:
                view = self.poll()
                if view.states is not None and view.error is None:
                    self._seen(view.base, view.states)
            except Exception:  # one bad round (a full disk, say) must not end the following
                print(mask(traceback.format_exc()), file=sys.stderr, flush=True)
            time.sleep(POLL_SECONDS)

    def poll(self) -> View:
        with self._lock:
            return self._poll()

    def fresh(self) -> View:
        """The backlog, read again unless it was just read. A server that is down is asked again only by ``follow``."""
        with self._lock:
            view = self.view
            if view.base != self._base() or (view.error is None and time.monotonic() - self._read_at > FRESH_SECONDS):
                view = self._poll()
        if view.base is None:
            raise ApiError(409, "not_configured", "Set the Zoom Backlog server's address in Settings first.")
        if view.summaries is None:
            raise ApiError(view.error.status, view.error.code, view.error.message, view.error.detail)
        return view

    def _poll(self) -> View:
        base = self._base()
        if self.view.base != base:
            self.view = View(base=base)
        if base is None:
            return self.view
        server, known = BacklogServer(base), self.view.states or {}
        try:
            summaries = server.get(timeout=POLL_TIMEOUT_SECONDS)
            before = {entry["product"]["id"]: entry["lastChangeAt"] for entry in self.view.summaries or []}
            states = {}
            for entry in summaries:
                product = entry["product"]["id"]
                same = product in known and before[product] == entry["lastChangeAt"]
                states[product] = known[product] if same else _without_texts(server.get(product))
        except ApiError as error:
            self.view = replace(self.view, error=error)
            return self.view
        except (KeyError, TypeError):
            self.view = replace(self.view, error=ApiError(502, "upstream_error", STRANGER, f"{base} did not answer with products"))
            return self.view
        version = hashlib.sha256(json.dumps([base, summaries]).encode()).hexdigest()[:16]
        self.view = View(base, summaries, states, version, datetime.now(timezone.utc).isoformat())
        self._read_at = time.monotonic()
        return self.view


def _without_texts(state: dict) -> dict:
    """A product's state without the full text of its material, which its first changes carry whole."""
    for change in state["changes"]:
        for op in change["ops"]:
            if op["op"] == "source.add":
                del op["source"]["lines"]
    return state


def all_items(view: View) -> list[dict]:
    """Every product's items in one list. Each blocker is named ``<product>/<item>``, its own product's too."""
    return [
        {
            **{key: item[key] for key in ("id", "productId", "parentId", "kind", "title", "summary", "horizon", "status", "rank")},
            "blockedBy": [ref if "/" in ref else f"{product}/{ref}" for ref in item["blockedBy"]],
        }
        for product, state in view.states.items()
        for item in state["items"]
    ]


def newest_pass(view: View, mark: str) -> dict | None:
    """The agent's pass that began last among those whose id ends with a chat's ``mark``: its product, and its first change's time."""
    begun: dict[tuple[str, str], str] = {}
    for product, state in view.states.items():
        for change in state["changes"]:
            if change["actor"] == "groomer" and (change["runId"] or "").endswith(mark):
                begun.setdefault((product, change["runId"]), change["at"])
    if not begun:
        return None
    (product, _), at = max(begun.items(), key=lambda one: one[1])
    return {"product": product, "at": at}
