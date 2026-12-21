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

import contextlib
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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[3]
APP_SOURCE = REPOSITORY / "apps" / "kiro-crew"
SECRET = "test-proxy-secret"
POLISH = "Zażółć gęślą jaźń"


def server_id(url: str) -> str:
    """A server as every link of the page names it."""
    return hashlib.sha256(url.encode()).hexdigest()[:8]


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


@contextlib.contextmanager
def http_server(answer: bytes):
    """A server that is not Zoom Backlog: its address, at which every GET gets the same bytes."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.send_header("Content-Length", str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)

        def log_message(self, *args) -> None:
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        yield f"http://127.0.0.1:{server.server_port}"
        server.shutdown()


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

    def __init__(self, folder: Path, gateway: dict[str, str]):
        self.gateway = gateway
        self.root = folder / "apps" / "zoom-backlog"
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
            **self.gateway,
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


class Gateway:
    """Kiro Crew's side of the bell: exchanges the app's secret for a token and keeps what is pushed."""

    def __init__(self):
        notes = self.notes = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                answer = {}
                if self.path == "/api/apps/zoom-backlog/token" and self.headers["X-App-Secret"] == SECRET:
                    answer = {"token": "a-token", "expires_in": 300}
                elif self.path == "/api/notifications/push" and self.headers["Cookie"].endswith("=a-token"):
                    notes.append(body)
                else:
                    raise AssertionError(f"unexpected call {self.path}")
                raw = json.dumps(answer).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *args) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{self.server.server_port}"
        self.environment = {
            "KIROCREW_GATEWAY_ORIGIN": origin,
            "KIROCREW_GATEWAY_ORIGIN_PROOF": hmac.new(SECRET.encode(), origin.encode(), hashlib.sha256).hexdigest(),
        }

    def wait_for(self, count: int) -> None:
        deadline = time.monotonic() + 20
        while len(self.notes) < count:
            if time.monotonic() > deadline:
                raise AssertionError(f"{len(self.notes)} of {count} notes came")
            time.sleep(0.1)

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class BackendTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        cls.backlog = ZoomBacklog(cls.folder)
        cls.backlog.start()
        cls.backend = Backend(cls.folder, {})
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
                {"op": "item.create", "item": {**item, "id": "it-board1", "parentId": "it-epic01", "blockedBy": ["it-epic01"]}},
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
        target = "/api/status"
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
                    (401, {"code": "unauthenticated", "error": "This page and the app do not fit together. Reload the page.", "detail": "invalid proxy signature"}),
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

    def test_a_body_over_8_mb_is_refused_before_anything_else(self) -> None:
        body = b"x" * (8 * 1024 * 1024 + 1)
        status, reply = http("PUT", self.backend.base + "/api/config", body, {"Content-Type": "application/json"})
        self.assertEqual((status, reply["code"]), (413, "body_too_large"))

    # ── Settings ────────────────────────────────────────────────────────────

    def test_settings_refuse_anything_but_a_bare_http_origin(self) -> None:
        for bad in ["", "   ", None, 5190, "127.0.0.1:5190", "ftp://127.0.0.1:5190", "http://", "http://127.0.0.1:5190/api",
                    "http://127.0.0.1:5190/?x=1", "http://user:pw@127.0.0.1:5190", "http://127.0.0.1:99999", "http://token=DEMO_R2"]:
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
        status, reply = self.backend.signed("GET", "/api/status")
        self.assertEqual((status, reply["backlog_url"], reply["online"], reply["error"], reply["products"]), (200, self.backlog.url, True, None, len(self.backlog.call("GET", "/api/products"))))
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
        self.assertEqual(products[0]["openItems"], 1)

    def test_a_product_is_its_full_state(self) -> None:
        self.configure(self.backlog.url)
        status, state = self.backend.signed("GET", f"/api/products/{self.product}")
        self.assertEqual(status, 200)
        own = self.backlog.call("GET", f"/api/products/{self.product}")
        self.assertEqual({**state, "changes": None}, {**own, "changes": None, "server": self.backlog.url, "server_id": server_id(self.backlog.url)})
        self.assertEqual([change["reason"] for change in state["changes"]], [change["reason"] for change in own["changes"]])
        self.assertNotIn("lines", state["changes"][0]["ops"][0]["source"])
        self.assertEqual([item["id"] for item in state["items"]], ["it-epic01", "it-board1"])
        self.assertEqual(state["plans"]["week"]["goal"], "Ship the price board.")

    def test_a_source_reads_with_its_lines(self) -> None:
        self.configure(self.backlog.url)
        status, source = self.backend.signed("GET", f"/api/products/{self.product}/sources/{self.source_id}")
        self.assertEqual(status, 200)
        self.assertEqual(source["lines"], [POLISH, "We ship the price board this week."])

    def test_unknown_products_and_sources_are_404_in_words(self) -> None:
        self.configure(self.backlog.url)
        status, reply = self.backend.signed("GET", "/api/products/%C5%82odz")
        self.assertEqual((status, reply), (404, {"code": "not_found", "error": "This product is not there any more.", "detail": "unknown product łodz"}))
        status, reply = self.backend.signed("GET", f"/api/products/{self.product}/sources/src-none")
        self.assertEqual((status, reply), (404, {"code": "not_found", "error": "This source is not there any more.", "detail": None}))

    def test_items_of_every_product_come_in_one_list_with_blockers_named_in_full(self) -> None:
        self.configure(self.backlog.url)
        status, items = self.backend.signed("GET", "/api/items")
        self.assertEqual(status, 200)
        board = next(item for item in items if item["id"] == "it-board1")
        self.assertEqual((board["productId"], board["parentId"], board["horizon"]), (self.product, "it-epic01", "week"))
        self.assertEqual(board["blockedBy"], [f"{self.product}/it-epic01"])

    # ── What a person may change ────────────────────────────────────────────

    def another_product(self, name: str) -> str:
        self.configure(self.backlog.url)
        product = self.backlog.call("POST", "/api/products", {"name": name, "vision": "For one test."})["id"]
        self.addCleanup(shutil.rmtree, self.backlog.data / product, True)
        return product

    def test_a_product_is_created_once_and_is_there_at_once(self) -> None:
        self.configure(self.backlog.url)
        new = {"server": self.backlog.url, "name": "Żółw “9”", "vision": "Slow and sure."}
        status, reply = self.backend.signed("POST", "/api/products", new)
        self.assertEqual(status, 200, reply)
        self.addCleanup(shutil.rmtree, self.backlog.data / reply["id"], True)
        self.assertEqual(self.backend.signed("GET", f"/api/products/{reply['id']}")[1]["product"], {
            "id": reply["id"], "name": "Żółw “9”", "vision": "Slow and sure.", "slot": self.backlog.call("GET", f"/api/products/{reply['id']}")["product"]["slot"]})
        self.assertIn(reply["id"], [entry["product"]["id"] for entry in self.backend.signed("GET", "/api/products")[1]])
        for body, code, words in (
            (new, 409, "There is already a product called “Żółw “9””. Give this one another name."),
            ({**new, "name": " "}, 422, "Give the product a name."),
            ({**new, "name": 7}, 422, "Give the product a name."),
            ({**new, "name": "Another", "vision": None}, 422, "Say in a sentence what the product is for."),
        ):
            with self.subTest(words):
                self.assertEqual(self.backend.signed("POST", "/api/products", body), (code, {"code": "refused", "error": words, "detail": None}))

    def test_notes_are_added_as_a_source_word_for_word(self) -> None:
        product = self.another_product("Notes")
        text = f"{POLISH}\r\n\r\n--x\r\nContent-Disposition: form-data; name=\"kind\"\r\n"
        status, reply = self.backend.signed("POST", f"/api/products/{product}/sources", {
            "kind": "notes", "title": f"{POLISH} \"one\"", "occurredOn": "2026-12-18", "text": text, "server": self.backlog.url})
        self.assertEqual(status, 200, reply)
        source = self.backlog.call("GET", f"/api/products/{product}/sources/{reply['id']}")
        self.assertEqual((source["kind"], source["title"], source["occurredOn"]), ("notes", f"{POLISH} \"one\"", "2026-12-18"))
        self.assertEqual(source["lines"], [POLISH, "", "--x", 'Content-Disposition: form-data; name="kind"'])
        state = self.backend.signed("GET", f"/api/products/{product}")[1]
        self.assertEqual([(s["id"], s["groomed"]) for s in state["sources"]], [(reply["id"], False)])
        self.assertEqual(state["changes"][-1]["actor"], "user")

    def test_what_was_meant_for_another_server_goes_nowhere(self) -> None:
        self.configure(self.backlog.url)
        product = self.another_product("Two servers")
        before = self.backlog.call("GET", f"/api/products/{product}")
        item = {"id": "it-aaaaaa", "productId": product, "parentId": None, "kind": "item", "title": "One", "summary": "One.",
                "horizon": "later", "status": "open", "rank": 1, "blockedBy": [], "evidence": []}
        source = {"kind": "notes", "title": "T", "occurredOn": "2026-12-18", "text": "x"}
        folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        self.addCleanup(shutil.rmtree, folder, True)
        other = ZoomBacklog(folder)
        other.start()
        self.addCleanup(lambda: stop(other.process))
        self.addCleanup(self.configure, self.backlog.url)
        self.assertEqual(other.call("POST", "/api/products", {"name": "Two servers", "vision": "The same name."})["id"], product)
        other.call("POST", f"/api/products/{product}/changes", {
            "actor": "user", "runId": None, "reason": "asked for", "ops": [{"op": "item.create", "item": item}]})
        self.configure(other.url)
        there = other.call("GET", f"/api/products/{product}")
        writes = (("/api/products", {"name": "New", "vision": "x"}), (f"/api/products/{product}/sources", source), (f"/api/products/{product}/changes/1/undo", {}),
                  ("/api/products/only-on-the-first/sources", source))
        for path, body in writes:
            with self.subTest(path):
                status, reply = self.backend.signed("POST", path, {**body, "server": self.backlog.url})
                self.assertEqual((status, reply["code"]), (409, "server_changed"))
                self.assertEqual(reply["error"], f"This was meant for {self.backlog.url}, and the page now follows {other.url}. Nothing was changed.")
                status, reply = self.backend.signed("POST", path, body)
                self.assertEqual((status, reply["code"]), (422, "invalid_body"))
        self.assertEqual(other.call("GET", f"/api/products/{product}"), there)
        self.assertEqual(len(other.call("GET", "/api/products")), 1)
        self.assertEqual(self.backlog.call("GET", f"/api/products/{product}"), before)
        self.assertEqual(self.backend.signed("GET", f"/api/products/{product}")[1]["server"], other.url)
        self.assertEqual(self.backend.signed("POST", writes[2][0], {"server": other.url}), (200, {"seq": 2}))

    def test_bad_material_is_refused_with_the_reason(self) -> None:
        self.configure(self.backlog.url)
        good = {"kind": "notes", "title": "T", "occurredOn": "2026-12-18", "text": "x", "server": self.backlog.url}
        target = f"/api/products/{self.product}/sources"
        refused = {  # the first three the page never sends
            "no text": ({**good, "text": " \n"}, "text must be a non-empty string"),
            "a title that is a number": ({**good, "title": 7}, "title must be a non-empty string"),
            "a server that is a number": ({**good, "server": 7}, "server must name"),
            "an impossible date": ({**good, "occurredOn": "2026-02-30"}, "Give it a real date."),
            "an unknown kind": ({**good, "kind": "rumour"}, "kind must be one of"),
        }
        before = self.backlog.call("GET", f"/api/products/{self.product}")["sources"]
        for name, (body, reason) in refused.items():
            with self.subTest(name):
                status, reply = self.backend.signed("POST", target, body)
                self.assertEqual(status, 422)
                self.assertIn(reason, reply["detail"] or reply["error"])
        # Large enough that the server's refusal would overtake the upload.
        status, reply = self.backend.signed("POST", "/api/products/nowhere/sources", {**good, "text": "x" * 4_000_000})
        self.assertEqual((status, reply["code"]), (404, "not_found"))
        self.assertEqual(self.backlog.call("GET", f"/api/products/{self.product}")["sources"], before)

    def test_the_newest_pass_of_a_chat_is_found_in_whichever_product_it_is(self) -> None:
        mark, other = "-c0123abcd", "-c0123abce"
        first, second = self.another_product("Pass one"), self.another_product("Pass two")
        for index in range(6):
            self.another_product(f"Later {index}")
        self.assertEqual(self.backend.signed("GET", f"/api/passes/{mark}"), (200, None))
        at = {}
        for product, run in ((first, f"a{mark}"), (second, f"b{mark}"), (second, f"b{mark}"), (first, f"c{other}"), (first, None)):
            plan = {"horizon": "week", "goal": f"{run} {len(at)}", "from": "2026-12-14", "to": "2026-12-20", "evidence": []}
            before = self.backlog.call("GET", f"/api/products/{product}")["plans"]["week"]
            change = self.backlog.call("POST", f"/api/products/{product}/changes", {
                "actor": "groomer" if run else "user", "runId": run, "reason": "agreed", "ops": [{"op": "plan.set", "before": before, "after": plan}]})
            at.setdefault(run, change["at"])
            time.sleep(0.01)
        time.sleep(1.1)  # until the backend reads the server again
        self.assertEqual(self.backend.signed("GET", f"/api/passes/{mark}"), (200, {"product": second, "at": at[f"b{mark}"]}))
        self.assertEqual(self.backend.signed("GET", f"/api/passes/{other}"), (200, {"product": first, "at": at[f"c{other}"]}))
        # A change that a person makes is no pass of the agent's, whatever id it carries.
        manual, only = f"manual{mark}", "-c0123abcf"
        for product, run in ((first, manual), (first, f"manual{only}")):
            before = self.backlog.call("GET", f"/api/products/{product}")["plans"]["week"]
            self.backlog.call("POST", f"/api/products/{product}/changes", {
                "actor": "user", "runId": run, "reason": "by hand", "ops": [{"op": "plan.set", "before": before, "after": {**plan, "goal": run}}]})
        time.sleep(1.1)
        self.assertEqual(self.backend.signed("GET", f"/api/passes/{mark}"), (200, {"product": second, "at": at[f"b{mark}"]}))
        self.assertEqual(self.backend.signed("GET", f"/api/passes/{only}"), (200, None))
        for bad in ("-c", "x", "-c0123ABCD", "-c0123abcd0"):
            self.assertEqual(self.backend.signed("GET", f"/api/passes/{bad}")[1]["code"], "no_such_route")

    def test_a_change_is_undone_once_and_the_undo_can_be_undone(self) -> None:
        product = self.another_product("Undo")
        item = {"id": "it-aaaaaa", "productId": product, "parentId": None, "kind": "item", "title": "One", "summary": "One.",
                "horizon": "later", "status": "open", "rank": 1, "blockedBy": [], "evidence": []}
        self.backlog.call("POST", f"/api/products/{product}/changes", {
            "actor": "user", "runId": None, "reason": "asked for", "ops": [{"op": "item.create", "item": item}]})
        self.assertEqual(self.backend.signed("POST", f"/api/products/{product}/changes/1/undo", {"server": self.backlog.url}), (200, {"seq": 2}))
        state = self.backend.signed("GET", f"/api/products/{product}")[1]
        self.assertEqual((state["items"][0]["status"], state["changes"][0]["undoneBy"]), ("dropped", 2))
        status, reply = self.backend.signed("POST", f"/api/products/{product}/changes/1/undo", {"server": self.backlog.url})
        self.assertEqual((status, reply["error"]), (409, "It was undone already."))
        self.assertEqual(self.backend.signed("POST", f"/api/products/{product}/changes/2/undo", {"server": self.backlog.url})[1], {"seq": 3})
        self.assertEqual(self.backend.signed("GET", f"/api/products/{product}")[1]["items"][0]["status"], "open")
        self.assertEqual(self.backend.signed("POST", f"/api/products/{product}/changes/99/undo", {"server": self.backlog.url})[0], 404)

    def test_nothing_else_can_be_changed_from_the_page(self) -> None:
        self.configure(self.backlog.url)
        before = self.backlog.call("GET", "/api/products")
        for method, target in [("DELETE", f"/api/products/{self.product}"),
                               ("PUT", "/api/config/extra"), ("POST", f"/api/products/{self.product}/changes"),
                               ("POST", f"/api/products/{self.product}/slot"), ("GET", "/api/events"), ("GET", "/elsewhere")]:
            with self.subTest(f"{method} {target}"):
                body = {"name": "Sneaky", "vision": "No."} if method != "GET" else None
                self.assertEqual(self.backend.signed(method, target, body)[0], 404)
        self.assertEqual(self.backlog.call("GET", "/api/products"), before)

    # ── A server that is not there ──────────────────────────────────────────

    def refused_by(self, url: str) -> tuple[str, str]:
        """What both a first read and the status say of a server that gives nothing: the words, and the raw reason."""
        status, reply = self.backend.signed("PUT", "/api/config", {"backlog_url": url})
        self.assertEqual((status, reply["online"], reply["products"]), (200, False, 0))
        read, answer = self.backend.signed("GET", "/api/products")
        self.assertEqual((read, answer["error"], answer["detail"]), (502, reply["error"], reply["detail"]))
        self.assertNotRegex(reply["error"], r"http|Error|\d")  # the address and the cause are for "Details"
        return reply["error"], reply["detail"]

    def test_a_stopped_server_is_said_in_plain_words(self) -> None:
        url = f"http://127.0.0.1:{free_port()}"
        words, detail = self.refused_by(url)
        self.assertEqual(words, "Nothing is running at its address. Start the Zoom Backlog server, or check the address in Settings.")
        self.assertTrue(detail.startswith(f"{url}: ["), detail)

    def test_an_address_that_names_no_machine_points_to_settings(self) -> None:
        words, detail = self.refused_by("http://no-such-host.invalid:5190")
        self.assertEqual(words, "Its address cannot be reached from here. Check it in Settings.")
        self.assertTrue(detail.startswith("http://no-such-host.invalid:5190: "), detail)

    def test_a_server_that_never_answers_is_said_to_be_late(self) -> None:
        with socket.create_server(("127.0.0.1", 0)) as silent:  # accepts the connection, sends nothing
            url = f"http://127.0.0.1:{silent.getsockname()[1]}"
            self.assertEqual(self.refused_by(url), ("It did not answer in time. It may be busy: wait a moment, or restart it.", f"{url}: timed out"))

    def test_a_server_that_is_not_zoom_backlog_is_said_so(self) -> None:
        words, detail = self.refused_by(self.backend.base)  # this backend, asked without a signature
        self.assertIn("with an error", words)
        self.assertIn(f"{self.backend.base} answered 401", detail)
        with http_server(b"<h1>Hello</h1>") as page, http_server(b'[{"name": "another API"}]') as api:
            for url, reason in ((page, "JSON"), (api, "products")):
                words, detail = self.refused_by(url)
                self.assertEqual(words, "What answers at its address is not a Zoom Backlog server. Check the address in Settings.")
                self.assertEqual(detail, f"{url} did not answer with {reason}")

    def test_the_stack_app_is_offered_only_while_the_server_is_down_and_the_app_is_on(self) -> None:
        stack = self.backend.root.parent / "some-stack"
        stack.mkdir()
        self.addCleanup(shutil.rmtree, stack, True)
        down = {"backlog_url": f"http://127.0.0.1:{free_port()}"}
        for enabled, page in ((False, None), (True, "/apps/some-stack")):
            with self.subTest(enabled=enabled):
                (stack / "installed.json").write_text(json.dumps({"name": "some-stack", "displayName": "Stack", "enabled": enabled}), encoding="utf-8")
                self.assertEqual(self.backend.signed("PUT", "/api/config", down)[1]["stack"], page)
        self.assertIsNone(self.backend.signed("PUT", "/api/config", {"backlog_url": self.backlog.url})[1]["stack"])


class RestartTest(unittest.TestCase):
    """One server and one backend, stopped and started: what was read stays, and the bell rings once."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.gateway = Gateway()
        self.addCleanup(self.gateway.close)
        self.backlog = ZoomBacklog(self.folder)
        self.backlog.start()
        self.addCleanup(lambda: stop(self.backlog.process))
        self.backend = Backend(self.folder, self.gateway.environment)
        self.backend.start()
        self.addCleanup(lambda: stop(self.backend.process))
        self.product = self.backlog.call("POST", "/api/products", {"name": POLISH, "vision": "Łódź."})["id"]
        self.groom("before", "it-aaaaaa")
        self.assertTrue(self.backend.signed("PUT", "/api/config", {"backlog_url": self.backlog.url})[1]["online"])

    def groom(self, run: str, item: str) -> None:
        """A whole pass: material, one item from it, the closing change."""
        source = self.backlog.call("POST", f"/api/products/{self.product}/sources", {
            "kind": "notes", "title": run, "occurredOn": "2026-12-18", "text": "We do it."})["ops"][0]["source"]["id"]
        new = {"id": item, "productId": self.product, "parentId": None, "kind": "item", "title": "Do it", "summary": "Done.",
               "horizon": "week", "status": "open", "rank": 1, "blockedBy": [],
               "evidence": [{"sourceId": source, "from": 1, "to": 1, "quote": "We do it."}]}
        for op in ({"op": "item.create", "item": new}, {"op": "source.groomed", "sourceIds": [source]}):
            self.backlog.call("POST", f"/api/products/{self.product}/changes", {"actor": "groomer", "runId": run, "reason": "said so", "ops": [op]})

    def restart_backend(self) -> None:
        stop(self.backend.process)
        self.backend.start()

    def test_a_groom_that_ends_rings_once_also_after_a_restart(self) -> None:
        time.sleep(4)  # the first look at the server, which tells nothing of what is already there
        self.groom("run 2&x", "it-bbbbbb")
        self.gateway.wait_for(1)
        time.sleep(4)
        self.restart_backend()
        time.sleep(8)
        self.assertEqual(self.gateway.notes, [{
            "channel": "groomed", "title": f"{POLISH} is groomed: 1 added", "body": "No goal for this week yet.",
            "url": f"/apps/zoom-backlog?product={self.product}&tab=changes&pass=run+2%26x&server={server_id(self.backlog.url)}", "group_key": f"groomed-{self.product}",
        }])

    def test_a_pass_that_closes_late_rings_once_and_counts_what_was_redone(self) -> None:
        time.sleep(4)
        changes = f"/api/products/{self.product}/changes"
        source = self.backlog.call("GET", f"/api/products/{self.product}")["sources"][0]["id"]
        rewrite = {"op": "item.update", "id": "it-aaaaaa", "before": {"summary": "Done."}, "after": {"summary": "Seen live."}}
        seq = self.backlog.call("POST", changes, {"actor": "groomer", "runId": "late", "reason": "clearer", "ops": [rewrite]})["seq"]
        undo = self.backend.signed("POST", f"{changes}/{seq}/undo", {"server": self.backlog.url})[1]["seq"]
        redo = self.backend.signed("POST", f"{changes}/{undo}/undo", {"server": self.backlog.url})[1]["seq"]
        self.restart_backend()
        time.sleep(8)
        self.assertEqual(self.gateway.notes, [])
        close = {"actor": "groomer", "runId": "late", "reason": "groomed", "ops": [{"op": "source.groomed", "sourceIds": [source]}]}
        self.backlog.call("POST", changes, close)
        self.gateway.wait_for(1)
        self.backlog.call("POST", changes, close)
        self.restart_backend()
        time.sleep(9)
        self.assertEqual([note["title"] for note in self.gateway.notes], [f"{POLISH} is groomed: 1 changed"])
        log = self.backend.signed("GET", f"/api/products/{self.product}")[1]["changes"]
        self.assertEqual([log[at - 1]["reason"] for at in (undo, redo)], [f"Undo of change {seq}: clearer", f"Redo of change {seq}: clearer"])

    def test_a_damaged_memory_of_the_bell_stops_nothing_and_rings_nothing_old(self) -> None:
        stop(self.backend.process)
        data = self.backend.root / "data"
        (data / "told.json").write_text("{", encoding="utf-8")
        self.backend.start()
        self.assertEqual(self.backend.signed("GET", "/api/products")[0], 200)
        time.sleep(8)
        self.assertEqual(self.gateway.notes, [])  # "before" had ended by then
        self.assertEqual((data / "told.damaged.json").read_text(encoding="utf-8"), "{")
        self.groom("after", "it-bbbbbb")
        self.gateway.wait_for(1)
        self.assertEqual([note["title"] for note in self.gateway.notes], [f"{POLISH} is groomed: 1 added"])

    def test_a_server_that_stops_leaves_the_last_read(self) -> None:
        self.assertEqual(self.backend.signed("GET", f"/api/products/{self.product}")[0], 200)
        before = self.backend.signed("GET", "/api/status")[1]
        stop(self.backlog.process)
        deadline = time.monotonic() + 20
        while self.backend.signed("GET", "/api/status")[1]["online"] and time.monotonic() < deadline:
            time.sleep(0.2)
        status = self.backend.signed("GET", "/api/status")[1]
        self.assertEqual((status["online"], status["version"], status["products"]), (False, before["version"], 1))
        self.assertGreaterEqual(status["read_at"], before["read_at"])
        read_at = status["read_at"]
        time.sleep(4)  # a round of asking a server that is down
        self.assertEqual(self.backend.signed("GET", "/api/status")[1]["read_at"], read_at)
        self.assertIn("Nothing is running", status["error"])
        self.assertEqual(self.backend.signed("GET", f"/api/products/{self.product}")[1]["items"][0]["title"], "Do it")


class UnconfiguredBackendTest(unittest.TestCase):
    """A fresh install: no URL is baked in, so the page asks for one."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="zb-crew-"))
        self.backend = Backend(self.folder, {})
        self.backend.start()

    def tearDown(self) -> None:
        stop(self.backend.process)
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_a_fresh_install_has_no_url_and_says_so(self) -> None:
        self.assertEqual(self.backend.signed("GET", "/api/status"), (200, {
            "backlog_url": None, "server_id": None, "online": False, "error": None, "detail": None, "stack": None, "version": "", "read_at": None, "products": 0}))
        status, reply = self.backend.signed("GET", "/api/products")
        self.assertEqual((status, reply["code"]), (409, "not_configured"))
        self.assertFalse((self.backend.root / "data").exists())

    def test_a_damaged_setting_is_set_aside_and_can_be_made_again(self) -> None:
        data = self.backend.root / "data"
        data.mkdir()
        for damaged in ("{", "[]", "{}", '{"backlog_url": 7}', '{"backlog_url": "127.0.0.1:5190"}'):
            with self.subTest(damaged):
                (data / "config.json").write_text(damaged, encoding="utf-8")
                status, reply = self.backend.signed("GET", "/api/status")
                self.assertEqual((status, reply["backlog_url"], reply["error"]), (200, None, None))
                self.assertEqual((data / "config.damaged.json").read_text(encoding="utf-8"), damaged)
                self.assertFalse((data / "config.json").exists())
        self.assertEqual(self.backend.signed("PUT", "/api/config", {"backlog_url": "http://127.0.0.1:9"})[1]["backlog_url"], "http://127.0.0.1:9")

    def test_without_a_secret_every_api_request_is_refused(self) -> None:
        stop(self.backend.process)  # the same app, restarted with no secret in its environment
        environment = {key: value for key, value in os.environ.items() if key != "KIROCREW_PROXY_SECRET"}
        environment.update(PORT=str(self.backend.port), KIROCREW_APP_NAME="zoom-backlog")
        self.backend.process = subprocess.Popen(
            [sys.executable, str(self.backend.root / "backend" / "server.py")], env=environment,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
        )
        wait_for_banner(self.backend.process, f"on 127.0.0.1:{self.backend.port}", "the app backend")
        self.assertEqual(self.backend.signed("GET", "/api/status")[0], 401)


if __name__ == "__main__":
    unittest.main()
