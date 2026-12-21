"""What the app keeps about its server: the address in use, and the server each request for the agent was made for.

``data/config.json`` holds the app's one setting. ``data/requests.json`` names, for every place a chat was opened about,
the server the page showed then. A request in a chat is only words and a link, and it may be sent later: the agent's
command (``skills/zoom-backlog/scripts/backlog.py``) compares the two, so that it never works on another server's backlog.
"""

from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path
from urllib.parse import urlsplit

from backlog import ApiError
from stored import set_aside

CONFIG = "config.json"
KEPT_REQUESTS = 200
_writing = threading.Lock()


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
    _write(data_dir / CONFIG, {"backlog_url": url})


def requests(data_dir: Path) -> dict[str, str]:
    """The server each place was asked about on, the latest last. A file that cannot be read knows of none."""
    try:
        kept = json.loads((data_dir / "requests.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return kept if isinstance(kept, dict) else {}


def note_request(data_dir: Path, place: str, server: str) -> None:
    with _writing:
        kept = requests(data_dir)
        kept.pop(place, None)
        kept[place] = server
        _write(data_dir / "requests.json", dict(list(kept.items())[-KEPT_REQUESTS:]))


def _write(path: Path, content: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    staged = path.with_suffix(".tmp")
    staged.write_text(json.dumps(content, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(staged, path)
