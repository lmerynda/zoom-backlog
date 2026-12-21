"""What the page and the command say of a server's answer that is an error: known refusals in words, the rest as a raw reason."""

from __future__ import annotations

import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from backlog import ApiError, BacklogServer  # noqa: E402

RAW = "[WinError 10061] TOKEN_2=DEMO6"


class RefusalTest(unittest.TestCase):
    def setUp(self) -> None:
        test = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                status, body = test.answer
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args) -> None:
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base = f"http://127.0.0.1:{server.server_port}"

    def refused(self, status: int, body: bytes) -> ApiError:
        self.answer = status, body
        with self.assertRaises(ApiError) as caught:
            BacklogServer(self.base).get("atlas")
        return caught.exception

    def test_a_reason_nobody_knows_is_kept_apart_from_the_words_and_masked(self) -> None:
        for status in (400, 404, 409, 413, 422, 500):
            for body in (json.dumps({"error": RAW}).encode(), b"<h1>TOKEN_2=DEMO6</h1>", b""):
                with self.subTest(status=status, body=body):
                    error = self.refused(status, body)
                    self.assertNotIn("WinError", error.message)
                    self.assertNotIn("DEMO6", f"{error.message} {error.detail}")
                    self.assertIn(f"{self.base} answered {status}: ", error.detail)
                    self.assertNotEqual(error.code, "not_found")  # what another program does not have says nothing of the backlog
        self.assertIn("[WinError 10061] TOKEN_2=•••", self.refused(409, json.dumps({"error": RAW}).encode()).detail)

    def test_a_refusal_the_server_is_known_for_is_said_in_words_alone(self) -> None:
        for status, reason, words in (
            (404, "unknown product atlas", "This product is not there any more."),
            (404, "unknown source src-1", "This source is not there any more."),
            (404, "no change 99 in atlas", "This change is not there any more."),
            (409, "change 1 was already undone by change 2", "It was undone already."),
            (409, 'op 1: it-a.title is now "x", not "y"; re-read the product', "What it changed was changed again since. Undo the later change first."),
            (409, "There is already a product called “TOKEN_2=DEMO6 pilot”. Give this one another name.", "There is already a product called “TOKEN_2=••• pilot”. Give this one another name."),
            (413, "request body too large", "That is more text than the server takes. Split it in two."),
            (422, "title must be a non-empty string", "Give it a title."),
            (422, 'occurredOn must be a real YYYY-MM-DD date (got "2026-02-30")', "Give it a real date."),
            (422, "the text is empty: nothing to add", "The text is empty, so there is nothing to add."),
            (422, "change 3 only adds or grooms sources; that cannot be undone", "It only added or groomed material. That cannot be undone."),
        ):
            with self.subTest(reason):
                error = self.refused(status, json.dumps({"error": reason}).encode())
                self.assertEqual((error.status, error.message, error.detail), (status, words, None))
                self.assertEqual(error.code, "not_found" if status == 404 else "refused")


if __name__ == "__main__":
    unittest.main()
