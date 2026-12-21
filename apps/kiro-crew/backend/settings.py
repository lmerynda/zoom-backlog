"""The app's one setting, the address of its server, kept in ``data/config.json``, and the short id by which links name it.

A link in a chat, a note or a bookmark may be opened after the page went on to another server, where the same product
id is another product. So every link of this app ends with ``&server=<id>``, and whoever opens one compares it: the page
(``ui/src/place.tsx``) and the agent's command (``skills/zoom-backlog/scripts/backlog.py``).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

from backlog import ApiError
from stored import set_aside

CONFIG = "config.json"


def parse_backlog_url(value: object) -> str:
    """The Zoom Backlog server's origin, such as ``http://127.0.0.1:5190``."""
    if not isinstance(value, str) or not value.strip():
        raise ApiError(422, "invalid_url", "Write where the Zoom Backlog server runs, such as http://127.0.0.1:5190.")
    text = value.strip()
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https") or not re.fullmatch(r"[\w.:-]+", parts.hostname or ""):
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


def server_id(url: str) -> str:
    """The server as a link names it. It says nothing of where the server runs."""
    return hashlib.sha256(url.encode()).hexdigest()[:8]


def saved_url(data_dir: Path) -> str | None:
    """The server's address; None when none was saved, or the file holds none that can be used: it is set aside then."""
    try:
        return read_url(data_dir)
    except Damaged as error:
        set_aside(data_dir / CONFIG, error.__cause__)
        return None


class Damaged(Exception):
    """The setting is there and cannot be used."""


def read_url(data_dir: Path) -> str | None:
    """As ``saved_url``, and leaves the file as it is."""
    path = data_dir / CONFIG
    if not path.is_file():
        return None
    try:
        return parse_backlog_url(json.loads(path.read_text(encoding="utf-8"))["backlog_url"])
    except (ValueError, KeyError, TypeError, ApiError) as error:
        raise Damaged from error


def save_url(data_dir: Path, url: str) -> None:
    path = data_dir / CONFIG
    path.parent.mkdir(parents=True, exist_ok=True)
    staged = path.with_suffix(".tmp")
    staged.write_text(json.dumps({"backlog_url": url}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(staged, path)
