"""Bell notifications from this app's backend to the Kiro Crew gateway that started it.

Stdlib only. The gateway hands a backend its own address and the app's secret in the
environment; the address is used only when its proof was made with that secret.
"""

from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import os
import threading
import time
import urllib.error
import urllib.request
from typing import Mapping
from urllib.parse import urlsplit

TIMEOUT_SECONDS = 10


class _Unanswered(Exception):
    """The note went out, the answer did not come."""


class Bell:
    """Pushes notes on the channels the app's manifest declares."""

    def __init__(self, env: Mapping[str, str] = os.environ):
        self.app = env.get("KIROCREW_APP_NAME", "")
        self._secret = env.get("KIROCREW_PROXY_SECRET", "")
        origin = env.get("KIROCREW_GATEWAY_ORIGIN", "")
        proof = hmac.new(self._secret.encode(), origin.encode(), hashlib.sha256).hexdigest()
        trusted = bool(self._secret and origin) and hmac.compare_digest(proof, env.get("KIROCREW_GATEWAY_ORIGIN_PROOF", ""))
        self.origin = origin if trusted else None
        self._token = ""
        self._token_until = 0.0
        self._lock = threading.Lock()

    def awake(self) -> bool:
        """Whether the gateway answers this app now. It shows nothing, so it may be asked as often as one likes."""
        if self.origin is None:
            return False
        with self._lock:
            self._token_until = 0.0
            try:
                self._cookie()
                return True
            except (OSError, http.client.HTTPException, ValueError, KeyError):
                return False

    def ring(self, channel: str, title: str, body: str, *, url: str, group: str, priority: str | None = None) -> bool:
        """Show one note; notes of the same ``group`` are stacked together. False when it was not delivered.

        A note that was sent but whose answer was late, cut off or unreadable counts as delivered: told
        again, it could ring twice.
        """
        if self.origin is None:
            return False
        note = {"channel": channel, "title": title, "body": body, "url": url, "group_key": group}
        if priority:
            note["priority"] = priority
        with self._lock:
            for _ in range(2):  # a token the gateway no longer takes is exchanged once
                try:
                    cookie = self._cookie()
                    try:
                        self._post("/api/notifications/push", note, {"Cookie": cookie})
                    except urllib.error.URLError:  # refused, or the note never got out
                        raise
                    except (OSError, http.client.HTTPException, ValueError) as error:
                        raise _Unanswered from error
                    return True
                except urllib.error.HTTPError as error:
                    error.close()
                    self._token_until = 0.0
                    if error.code not in (401, 403):
                        return False
                except _Unanswered:
                    return True
                except (OSError, http.client.HTTPException, ValueError, KeyError):
                    return False
        return False

    def _cookie(self) -> str:
        if time.monotonic() >= self._token_until:
            answer = self._post(f"/api/apps/{self.app}/token", {}, {"X-App-Secret": self._secret})
            self._token = answer["token"]
            self._token_until = time.monotonic() + max(0, answer["expires_in"] - 30)
        return f"mc_token_{urlsplit(self.origin).port}={self._token}"

    def _post(self, path: str, body: dict, headers: dict) -> dict:
        request = urllib.request.Request(
            self.origin + path, data=json.dumps(body).encode(), method="POST",
            headers={"Content-Type": "application/json", **headers},
        )
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.loads(response.read() or b"{}")
