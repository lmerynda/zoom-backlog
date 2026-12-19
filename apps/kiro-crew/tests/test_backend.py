"""Black-box tests of the Kiro Crew app backend, driven the way the gateway drives it.

The backend runs as a real child process from a copy of the app (as Kiro Crew
copies it into its data home), with PORT and KIROCREW_PROXY_SECRET in its
environment, and every API request is signed the way the gateway's reverse proxy
signs it. Behind it runs a real Zoom Backlog server (``node server/main.ts``) on
an empty temporary data folder, seeded through its own API.

Run from the repository root: ``python -m unittest discover -s apps/kiro-crew/tests``
(stdlib only; needs ``node`` on PATH for the Zoom Backlog server).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[3]
APP_SOURCE = REPOSITORY / "apps" / "kiro-crew"
SECRET = "test-proxy-secret"
POLISH = "Zażółć gęślą jaźń"


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def sign(method: str, target: str, body: bytes = b"", *, secret: str = SECRET, timestamp: int | None = None) -> str:
    stamp = str(int(time.time()) if timestamp is None else timestamp)
    message = f"{stamp}:{method}:{target}:{hashlib.sha256(body).hexdigest()}"
    return stamp + ":" + hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def wait_for_banner(process: subprocess.Popen, banner: str, what: str) -> None:
    """Wait for the line a server prints once it listens, then keep draining its output.

    Polling the port instead costs about 2 s per refused connect on Windows.
    """
    listening = threading.Event()

    def drain() -> None:
        for line in process.stdout:
            if banner in line:
                listening.set()

    threading.Thread(target=drain, daemon=True).start()
    if not listening.wait(30):
        process.kill()
        raise RuntimeError(f"{what} did not print {banner!r} within 30 s (exit code {process.poll()})")


def http(method: str, url: str, body: bytes | None = None, headers: dict[str, str | bytes] | None = None) -> tuple[int, object]:
    request = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        raw = error.read()
        return error.code, json.loads(raw.decode("utf-8")) if raw else None


def stop(process: subprocess.Popen | None) -> None:
    if process is None:
        return
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=10)
    if process.stdout:
        process.stdout.close()


class ZoomBacklog:
    """A real Zoom Backlog server on a free port and an empty temporary data folder."""

    def __init__(self, folder: Path):
        self.data = folder / "backlog-data"
        self.dist = folder / "backlog-dist"
        self.data.mkdir()
        self.dist.mkdir()
        self.port = 0
        self.process: subprocess.Popen | None = None

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def start(self) -> None:
        self.port = free_port()
        environment = {key: value for key, value in os.environ.items() if key not in ("HOST", "PUBLIC_ORIGINS")}
        environment.update(PORT=str(self.port), BACKLOG_DATA=str(self.data), BACKLOG_DIST=str(self.dist))
        self.process = subprocess.Popen(
            ["node", "server/main.ts"], cwd=REPOSITORY, env=environment,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
        )
        wait_for_banner(self.process, "listening on", "the Zoom Backlog server")

    def call(self, method: str, path: str, payload: object | None = None) -> object:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {} if payload is None else {"content-type": "application/json"}
        status, reply = http(method, self.url + path, body, headers)
        if status != 200:
            raise AssertionError(f"{method} {path}: {status} {reply}")
        return reply


class Backend:
    """The app backend, started from a copy of the app the way Kiro Crew starts it."""

    def __init__(self, folder: Path):
        self.root = folder / "installed-app"
        shutil.copytree(APP_SOURCE / "backend", self.root / "backend")
        shutil.copy(APP_SOURCE / "app.json", self.root / "app.json")
        self.port = free_port()
        self.process: subprocess.Popen | None = None

    @property
    def base(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def start(self) -> None:
        environment = {
            **os.environ,
            "PORT": str(self.port),
            "KIROCREW_APP_NAME": "zoom-backlog",
            "KIROCREW_PROXY_SECRET": SECRET,
        }
        self.process = subprocess.Popen(
            [sys.executable, str(self.root / "backend" / "server.py")], cwd=self.root, env=environment,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
        )
        wait_for_banner(self.process, f"on 127.0.0.1:{self.port}", "the app backend")

    def signed(self, method: str, target: str, payload: object | None = None) -> tuple[int, object]:
        body = b"" if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"X-KiroCrew-Proxy": sign(method, target, body)}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        return http(method, self.base + target, body if payload is not None else None, headers)


class BackendTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        cls.backlog = ZoomBacklog(cls.folder)
        cls.backlog.start()
        cls.backend = Backend(cls.folder)
        cls.backend.start()
        cls.product = cls.seed()

    @classmethod
    def tearDownClass(cls) -> None:
        stop(cls.backend.process)
        stop(cls.backlog.process)
        shutil.rmtree(cls.folder, ignore_errors=True)

    @classmethod
    def seed(cls) -> str:
        """One product with a source, an epic, an item and a week plan, all through the real API."""
        product = cls.backlog.call("POST", "/api/products", {"name": POLISH, "vision": "Łódź, Zürich and back."})["id"]
        change = cls.backlog.call("POST", f"/api/products/{product}/sources", {
            "kind": "transcript", "title": "Kick-off", "occurredOn": "2026-12-01",
            "text": f"{POLISH}\nWe ship the price board this week.\n",
        })
        source = next(op["source"] for op in change["ops"] if op["op"] == "source.add")
        evidence = [{"sourceId": source["id"], "from": 2, "to": 2, "quote": "We ship the price board this week."}]
        item = {
            "productId": product, "kind": "item", "title": "Players read the price board",
            "summary": "Done when the board shows live prices.", "horizon": "week", "status": "open", "rank": 1,
            "blockedBy": [], "evidence": evidence,
        }
        cls.backlog.call("POST", f"/api/products/{product}/changes", {
            "actor": "groomer", "runId": "run-1", "reason": "agreed in the kick-off",
            "ops": [
                {"op": "item.create", "item": {**item, "id": "it-epic01", "kind": "epic", "parentId": None, "title": "Trading"}},
                {"op": "item.create", "item": {**item, "id": "it-board1", "parentId": "it-epic01"}},
                {"op": "plan.set", "before": None, "after": {
                    "horizon": "week", "goal": "Ship the price board.", "from": "2026-12-01", "to": "2026-12-07",
                    "evidence": evidence,
                }},
            ],
        })
        cls.source_id = source["id"]
        return product

    def configure(self, url: str) -> None:
        status, reply = self.backend.signed("PUT", "/api/config", {"backlog_url": url})
        self.assertEqual(status, 200, reply)

    # ── The gateway signature ───────────────────────────────────────────────

    def test_health_answers_unsigned(self) -> None:
        self.assertEqual(http("GET", self.backend.base + "/health"), (200, {"status": "ok", "app": "zoom-backlog"}))

    def test_every_api_request_needs_a_valid_signature(self) -> None:
        target = "/api/config"
        # Built when sent, so a slow run cannot drift a timestamp across the 60 s edge.
        refused = {
            "no header": lambda: {},
            "empty header": lambda: {"X-KiroCrew-Proxy": ""},
            "no timestamp": lambda: {"X-KiroCrew-Proxy": "abc"},
            "negative timestamp": lambda: {"X-KiroCrew-Proxy": "-12:" + "0" * 64},
            "empty signature": lambda: {"X-KiroCrew-Proxy": f"{int(time.time())}:"},
            "wrong secret": lambda: {"X-KiroCrew-Proxy": sign("GET", target, secret="another-secret")},
            "stale by 62 s": lambda: {"X-KiroCrew-Proxy": sign("GET", target, timestamp=int(time.time()) - 62)},
            "from 62 s ahead": lambda: {"X-KiroCrew-Proxy": sign("GET", target, timestamp=int(time.time()) + 62)},
            "signed for another method": lambda: {"X-KiroCrew-Proxy": sign("PUT", target)},
            "signed for another path": lambda: {"X-KiroCrew-Proxy": sign("GET", "/api/products")},
            "non-ASCII signature": lambda: {"X-KiroCrew-Proxy": f"{int(time.time())}:ź".encode("utf-8")},
        }
        for name, headers in refused.items():
            with self.subTest(name):
                self.assertEqual(
                    http("GET", self.backend.base + target, None, headers()),
                    (401, {"code": "unauthenticated", "error": "invalid proxy signature"}),
                )
        self.assertEqual(self.backend.signed("GET", target)[0], 200)
        recent = {"X-KiroCrew-Proxy": sign("GET", target, timestamp=int(time.time()) - 55)}
        self.assertEqual(http("GET", self.backend.base + target, None, recent)[0], 200)

    def test_the_signature_binds_the_body(self) -> None:
        signed_for = json.dumps({"backlog_url": "http://127.0.0.1:1"}).encode()
        sent = json.dumps({"backlog_url": "http://127.0.0.1:2"}).encode()
        status, _ = http("PUT", self.backend.base + "/api/config", sent, {
            "X-KiroCrew-Proxy": sign("PUT", "/api/config", signed_for), "Content-Type": "application/json",
        })
        self.assertEqual(status, 401)

    def test_the_signature_covers_the_raw_target_with_its_query(self) -> None:
        self.configure(self.backlog.url)
        target = "/api/products?view=%C5%BC"
        self.assertEqual(self.backend.signed("GET", target)[0], 200)
        status, _ = http("GET", self.backend.base + target, None, {"X-KiroCrew-Proxy": sign("GET", "/api/products")})
        self.assertEqual(status, 401)

    def test_a_body_over_64_kib_is_refused_before_anything_else(self) -> None:
        body = b"x" * (64 * 1024 + 1)
        status, reply = http("PUT", self.backend.base + "/api/config", body, {"Content-Type": "application/json"})
        self.assertEqual((status, reply["code"]), (413, "body_too_large"))

    # ── Settings ────────────────────────────────────────────────────────────

    def test_settings_refuse_anything_but_a_bare_http_origin(self) -> None:
        for bad in ["", "   ", None, 5190, "127.0.0.1:5190", "ftp://127.0.0.1:5190", "http://", "http://127.0.0.1:5190/api",
                    "http://127.0.0.1:5190/?x=1", "http://user:pw@127.0.0.1:5190", "http://127.0.0.1:99999"]:
            with self.subTest(repr(bad)):
                status, reply = self.backend.signed("PUT", "/api/config", {"backlog_url": bad})
                self.assertEqual((status, reply["code"]), (422, "invalid_url"), reply)
        status, reply = self.backend.signed("PUT", "/api/config", ["http://127.0.0.1:5190"])
        self.assertEqual((status, reply["code"]), (422, "invalid_body"))
        status, _ = http("PUT", self.backend.base + "/api/config", b"{", {
            "X-KiroCrew-Proxy": sign("PUT", "/api/config", b"{"), "Content-Type": "application/json",
        })
        self.assertEqual(status, 400)

    def test_settings_are_saved_as_an_origin_in_data_config_json(self) -> None:
        self.configure(f" HTTP://127.0.0.1:{self.backlog.port}/ ".replace("HTTP", "http"))
        self.assertEqual(self.backend.signed("GET", "/api/config"), (200, {"backlog_url": self.backlog.url}))
        stored = json.loads((self.backend.root / "data" / "config.json").read_text(encoding="utf-8"))
        self.assertEqual(stored, {"backlog_url": self.backlog.url})

    # ── Reading the backlog ─────────────────────────────────────────────────

    def test_products_are_the_servers_own_summaries(self) -> None:
        self.configure(self.backlog.url)
        status, products = self.backend.signed("GET", "/api/products")
        self.assertEqual(status, 200)
        self.assertEqual(products, self.backlog.call("GET", "/api/products"))
        self.assertEqual(products[0]["product"]["name"], POLISH)
        self.assertEqual(products[0]["weekGoal"], "Ship the price board.")
        self.assertEqual(products[0]["openItems"], 2)

    def test_a_product_is_its_full_state(self) -> None:
        self.configure(self.backlog.url)
        status, state = self.backend.signed("GET", f"/api/products/{self.product}")
        self.assertEqual(status, 200)
        self.assertEqual(state, self.backlog.call("GET", f"/api/products/{self.product}"))
        self.assertEqual([item["id"] for item in state["items"]], ["it-epic01", "it-board1"])
        self.assertEqual(state["plans"]["week"]["goal"], "Ship the price board.")

    def test_a_source_reads_with_its_lines(self) -> None:
        self.configure(self.backlog.url)
        status, source = self.backend.signed("GET", f"/api/products/{self.product}/sources/{self.source_id}")
        self.assertEqual(status, 200)
        self.assertEqual(source["lines"], [POLISH, "We ship the price board this week."])

    def test_unknown_products_and_sources_are_404_with_the_servers_reason(self) -> None:
        self.configure(self.backlog.url)
        status, reply = self.backend.signed("GET", "/api/products/%C5%82odz")
        self.assertEqual((status, reply), (404, {"code": "not_found", "error": "unknown product łodz"}))
        status, reply = self.backend.signed("GET", f"/api/products/{self.product}/sources/src-none")
        self.assertEqual((status, reply["error"]), (404, "unknown source src-none"))

    def test_the_page_only_reads(self) -> None:
        self.configure(self.backlog.url)
        for method, target in [("POST", "/api/products"), ("DELETE", f"/api/products/{self.product}"),
                               ("PUT", "/api/config/extra"), ("GET", "/api/products/x/changes"),
                               ("GET", "/api/events"), ("GET", "/elsewhere")]:
            with self.subTest(f"{method} {target}"):
                status, _ = self.backend.signed(method, target, {} if method != "GET" else None)
                self.assertIn(status, (404, 405))
        before = self.backlog.call("GET", "/api/products")
        self.backend.signed("POST", "/api/products", {"name": "Sneaky", "vision": "No."})
        self.assertEqual(self.backlog.call("GET", "/api/products"), before)

    def test_a_stopped_server_is_said_in_plain_words(self) -> None:
        url = f"http://127.0.0.1:{free_port()}"
        self.configure(url)
        self.assertEqual(self.backend.signed("GET", "/api/products"), (502, {
            "code": "upstream_unreachable",
            "error": f"The Zoom Backlog server is not running at {url}. Start it, then press Refresh.",
        }))

    def test_an_address_that_names_no_machine_points_to_settings(self) -> None:
        self.configure("http://no-such-host.invalid:5190")
        self.assertEqual(self.backend.signed("GET", "/api/products"), (502, {
            "code": "upstream_unreachable",
            "error": "The Zoom Backlog server at http://no-such-host.invalid:5190 cannot be reached. Check its address in Settings.",
        }))

    def test_a_server_that_never_answers_is_said_to_be_late(self) -> None:
        with socket.create_server(("127.0.0.1", 0)) as silent:  # accepts the connection, sends nothing
            url = f"http://127.0.0.1:{silent.getsockname()[1]}"
            self.configure(url)
            self.assertEqual(self.backend.signed("GET", "/api/products"), (502, {
                "code": "upstream_unreachable",
                "error": f"The Zoom Backlog server at {url} did not answer in time. Press Refresh to try again.",
            }))

    def test_a_server_that_is_not_zoom_backlog_is_a_502(self) -> None:
        # This app backend answers /api/products unsigned with a 401: not a Zoom Backlog server.
        self.configure(self.backend.base)
        status, reply = self.backend.signed("GET", "/api/products")
        self.assertEqual((status, reply["code"]), (502, "upstream_error"))
        self.assertIn("answered 401", reply["error"])


class UnconfiguredBackendTest(unittest.TestCase):
    """A fresh install: no URL is baked in, so the page asks for one."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        self.backend = Backend(self.folder)
        self.backend.start()

    def tearDown(self) -> None:
        stop(self.backend.process)
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_a_fresh_install_has_no_url_and_says_so(self) -> None:
        self.assertEqual(self.backend.signed("GET", "/api/config"), (200, {"backlog_url": None}))
        status, reply = self.backend.signed("GET", "/api/products")
        self.assertEqual((status, reply["code"]), (409, "not_configured"))
        self.assertFalse((self.backend.root / "data").exists())

    def test_without_a_secret_every_api_request_is_refused(self) -> None:
        stop(self.backend.process)  # the same app, restarted with no secret in its environment
        environment = {key: value for key, value in os.environ.items() if key != "KIROCREW_PROXY_SECRET"}
        environment.update(PORT=str(self.backend.port), KIROCREW_APP_NAME="zoom-backlog")
        self.backend.process = subprocess.Popen(
            [sys.executable, str(self.backend.root / "backend" / "server.py")], env=environment,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
        )
        wait_for_banner(self.backend.process, f"on 127.0.0.1:{self.backend.port}", "the app backend")
        self.assertEqual(self.backend.signed("GET", "/api/config")[0], 401)


if __name__ == "__main__":
    unittest.main()
