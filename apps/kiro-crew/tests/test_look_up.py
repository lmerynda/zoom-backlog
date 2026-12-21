"""The one command an agent begins with, run as the agent runs it: from the app's own folder, against a real server."""

from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

from test_backend import APP_SOURCE, POLISH, ZoomBacklog, free_port, http_server, server_id, stop

PAGE = "http://127.0.0.1:5476/apps/zoom-backlog"
SAID = "We ship the price board this week."


class LookUpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        own = tempfile.TemporaryDirectory(prefix="zb-look-", ignore_cleanup_errors=True)
        cls.addClassCleanup(own.cleanup)
        cls.folder = Path(own.name)
        cls.app = cls.folder / "apps" / "zoom-backlog"
        for part in ("backend", "skills"):
            shutil.copytree(APP_SOURCE / part, cls.app / part)
        cls.backlog = ZoomBacklog(cls.folder)
        cls.backlog.start()
        cls.addClassCleanup(stop, cls.backlog.process)
        cls.of = f"server={server_id(cls.backlog.url)}"  # as every link of the page ends
        cls.page = f"{PAGE}?{cls.of}"
        cls.board = cls.product("Price board", "Prices at a glance.")
        cls.source = cls.add_source(cls.board, "Kick-off", f"{POLISH}\n{SAID}\nMaja: not before the feed.")
        evidence = [{"sourceId": cls.source, "from": 2, "to": 2, "quote": SAID}]
        item = {"productId": cls.board, "kind": "item", "parentId": None, "summary": "Done when prices are live.", "horizon": "week", "status": "open", "rank": 1, "blockedBy": [], "evidence": evidence}
        cls.plan = {"horizon": "week", "goal": "Ship the board.", "from": "2026-12-01", "to": "2026-12-07", "evidence": evidence}
        cls.change(cls.board, "run-1", "agreed in the kick-off", [
            {"op": "item.create", "item": {**item, "id": "it-epic01", "kind": "epic", "title": "Trading"}},
            {"op": "item.create", "item": {**item, "id": "it-feed01", "title": "A live feed", "horizon": "month"}},
            {"op": "item.create", "item": {**item, "id": "it-board1", "title": "Players read the board", "parentId": "it-epic01", "blockedBy": ["it-feed01"]}},
            {"op": "plan.set", "before": None, "after": cls.plan},
            {"op": "source.groomed", "sourceIds": [cls.source]},
        ])
        cls.review = cls.add_source(cls.board, "Review", "Maja: the feed is live.\nOla: then ship.")
        cls.other = cls.product("Price alerts", "Tells when a price moves.")

    def setUp(self) -> None:
        self.save("config.json", {"backlog_url": self.backlog.url})

    @classmethod
    def product(cls, name: str, vision: str) -> str:
        return cls.backlog.call("POST", "/api/products", {"name": name, "vision": vision})["id"]

    @classmethod
    def change(cls, product: str, run: str, reason: str, ops: list[dict]) -> dict:
        return cls.backlog.call("POST", f"/api/products/{product}/changes", {"actor": "groomer", "runId": run, "reason": reason, "ops": ops})

    @classmethod
    def add_source(cls, product: str, title: str, text: str) -> str:
        change = cls.backlog.call("POST", f"/api/products/{product}/sources", {"kind": "transcript", "title": title, "occurredOn": "2026-12-01", "text": text})
        return next(op["source"]["id"] for op in change["ops"] if op["op"] == "source.add")

    def save(self, name: str, content: object) -> None:
        (self.app / "data").mkdir(exist_ok=True)
        (self.app / "data" / name).write_text(json.dumps(content), encoding="utf-8")

    def ask(self, *words: str, refused: bool = False, chat: str = "") -> str:
        command = [sys.executable, "-I", "-B", str(self.app / "skills" / "zoom-backlog" / "scripts" / "backlog.py"), *words]
        env = {name: value for name, value in os.environ.items() if name != "KIROCREW_SESSION_KEY"} | ({"KIROCREW_SESSION_KEY": chat} if chat else {})
        done = subprocess.run(command, cwd=self.folder, env=env, capture_output=True, text=True, encoding="utf-8", timeout=60)
        self.assertEqual((done.returncode, done.stderr), (1 if refused else 0, ""), done.stdout)
        return done.stdout

    def test_a_products_link_gives_everything_a_grooming_pass_begins_with(self) -> None:
        said = self.ask(f"{PAGE}?{self.of}&product={self.board}")
        for part in (
            f"# Price board (product id {self.board})", f"Server ($BASE below): {self.backlog.url}", f"Today: {date.today().isoformat()}",
            "ENDED: plan the next 7 days): Ship the board.", "Month goal: none yet", json.dumps({"week": self.plan, "month": None}, ensure_ascii=False),
            f"End with this link: {PAGE}?product={self.board}&{self.of} ", f'"{PAGE}?product={self.board}&{self.of}" --items <id> <id>', "&tab=changes&pass=<runId>",
            f"[it-board1] Players read the board — Done when prices are live. (rank 1, in it-epic01, from {self.source}:2-2) — HELD UP by A live feed [{self.board}/it-feed01]",
            "a pass (run-1): agreed in the kick-off", "# New material (1 not groomed yet)", "1| Maja: the feed is live.\n2| Ola: then ship.",
            "# How it is done\n\n## Calling the API",
        ):
            with self.subTest(part):
                self.assertIn(part, said)
        self.assertNotIn(f"2| {SAID}", said)  # groomed already: its items say what came of it

    def test_an_items_link_gives_the_item_with_the_words_it_came_from(self) -> None:
        said = self.ask(f"{PAGE}?{self.of}&product={self.board}&item=it-feed01")
        for part in (
            "# A live feed", f"Server ($BASE below): {self.backlog.url}", f"End with this link: {PAGE}?product={self.board}&item=it-feed01&{self.of}",
            f"Holds up: Players read the board [{self.board}/it-board1]", f"> 2| {SAID}", f"  1| {POLISH}", "a pass: agreed in the kick-off",
        ):
            with self.subTest(part):
                self.assertIn(part, said)

    def test_the_pages_own_link_gives_every_product(self) -> None:
        for words in ((self.page,), (), ("all",), (f"{PAGE}?{self.of}&view=items&status=open",)):
            with self.subTest(words):
                said = self.ask(*words)
                self.assertIn("# Every product (", said)
                self.assertIn("Waits for grooming: 1 new, Review (2 lines)", said)
                self.assertIn("- this week: Players read the board [it-board1] — HELD UP by A live feed", said)

    def test_a_link_opens_exactly_what_it_names(self) -> None:
        everything = self.product("All", "Everything at once.")
        self.assertEqual(everything, "all")
        said = self.ask(f"{self.page}&product=all")
        self.assertIn("# All (product id all)", said)
        self.assertNotIn("# Every product", said)
        self.assertIn("# Every product (", self.ask("all"))
        for near in ("board", "price-boar", "price"):  # as a name each would find a product, or several
            with self.subTest(near):
                said = self.ask(f"{self.page}&product={near}", refused=True)
                self.assertEqual(said, "The product, item or source of this link is not on the server any more, so tell the person that, and stop.\n")
        for more in ("&item=it-none", "&source=src-none"):
            with self.subTest(more):
                self.assertEqual(self.ask(f"{self.page}&product={self.board}{more}", refused=True), said)

    def test_a_name_finds_its_product_and_a_doubt_is_asked_about(self) -> None:
        self.assertIn("# Price alerts (product id", self.ask("price ALERTS"))
        self.assertIn("# Price alerts (product id", self.ask("alerts"))
        self.assertIn("More than one product fits. These fit: Price board", self.ask("price", refused=True))
        self.assertIn("There is no product of that name. The products: Price board", self.ask("żółw", refused=True))
        self.assertIn("Price board has no such item.", self.ask("Price board", "--items", "it-none", refused=True))

    def test_words_are_found_in_items_and_in_meetings(self) -> None:
        said = self.ask("--find", "FEED live")
        self.assertIn(f"&item=<item>&{self.of})", said)
        self.assertIn("- item it-feed01: A live feed", said)
        self.assertIn(f"- source {self.review} (Review, 2026-12-01), line 1: Maja: the feed is live.", said)
        self.assertIn("Nowhere.", self.ask("--find", "elephant"))

    def test_items_come_whole(self) -> None:
        state = self.backlog.call("GET", f"/api/products/{self.board}")
        said = self.ask("Price board", "--items", "it-board1", "it-epic01")
        self.assertEqual([json.loads(line) for line in said.splitlines()[1:]], [next(one for one in state["items"] if one["id"] == wanted) for wanted in ("it-board1", "it-epic01")])

    def test_a_long_meeting_is_read_in_parts_without_losing_a_line(self) -> None:
        product = self.product("Long", "One long meeting.")
        lines = [f"Zoë {number}: {'żółw ' * 12}".strip() for number in range(1, 901)]
        source = self.add_source(product, "Long talk", "\n".join(lines))
        said, read = self.ask(f"{PAGE}?{self.of}&product={product}"), []
        while True:
            self.assertLess(len(said), 30_000)
            read += [line.split("| ", 1)[1] for line in said.splitlines() if line.split("| ")[0].isdigit()]
            rest = said.rpartition("come with: ")[2].strip() if "… not the end" in said else ""
            if not rest:
                break
            self.assertTrue(rest.startswith(f'"{PAGE}?product={product}&{self.of}" --source {source} --from '), rest)
            said = self.ask(*shlex.split(rest))
        self.assertEqual(read, lines)
        self.assertIn("has the lines 1 to 900", self.ask(product, "--source", source, "--from", "901", refused=True))
        self.assertIn("has the lines 1 to 900", self.ask(product, "--source", source, "--from", "0", refused=True))

    def test_a_large_product_fits_and_names_every_item(self) -> None:
        product = self.product("Large", "Two hundred items.")
        source = self.add_source(product, "All of it", "Everything.")
        item = {"productId": product, "kind": "item", "parentId": None, "summary": "Done when it is done. " * 10, "horizon": "later", "status": "open", "blockedBy": [],
                "evidence": [{"sourceId": source, "from": 1, "to": 1, "quote": "Everything."}]}
        self.change(product, "run-1", "all", [{"op": "item.create", "item": {**item, "id": f"it-{number:04}", "title": f"Item {number}", "rank": number}} for number in range(200)])
        said = self.ask(product)
        self.assertLess(len(said), 30_000)
        for number in range(200):
            self.assertIn(f"[it-{number:04}] Item {number}", said)
        self.assertIn("1| Everything.", said)

    def test_a_link_of_another_server_is_not_answered_from_this_one_whatever_is_asked_of_it(self) -> None:
        link = f"{PAGE}?product={self.board}&{self.of}"
        other = ZoomBacklog(Path(tempfile.mkdtemp(prefix="other-", dir=self.folder)))
        other.start()
        self.addCleanup(stop, other.process)
        other.call("POST", "/api/products", {"name": "Price board", "vision": "The other board."})
        self.save("config.json", {"backlog_url": other.url})
        for more in ((), ("--items", "it-feed01"), ("--source", self.source), ("--find", "feed")):
            with self.subTest(more):
                said = self.ask(link, *more, refused=True)
                self.assertIn(f"This link is of another Zoom Backlog server than the one the page follows now ({other.url}), so nothing was read", said)
                self.assertNotIn("board.", said)
        # Its own link is read, and so is a name alone, which says where it was read.
        for words in (f"{PAGE}?product={self.board}&server={server_id(other.url)}", "Price board"):
            said = self.ask(words)
            self.assertIn("The other board.", said)
            self.assertIn(f"dashboard follows ({other.url}).", said)
            self.assertIn(f"?product={self.board}&server={server_id(other.url)} ", said)

    def test_a_link_that_does_not_say_its_server_is_refused_before_anything_is_read(self) -> None:
        for link in (PAGE, f"{PAGE}?product={self.board}", f"{PAGE}?product={self.board}&server=", f"{PAGE}?product={self.board}&server=DEMO_1", f"{PAGE}?product={self.board}&{self.of}&{self.of}"):
            with self.subTest(link):
                self.assertEqual(self.ask(link, refused=True), "This link does not say which Zoom Backlog server it is of (server=…), so ask the person for the link again, as the page's address has it.\n")

    def test_every_answer_says_which_server_it_was_read_from(self) -> None:
        for words in (("Price board",), ("Price board", "--items", "it-feed01"), ("Price board", "--source", self.source), ("--find", "feed"), ()):
            with self.subTest(words):
                self.assertEqual(self.ask(*words).splitlines()[0], f"Read on this computer, from the server this computer's dashboard follows ({self.backlog.url}).")

    def test_nothing_to_read_is_said_with_what_to_do(self) -> None:
        self.save("config.json", {"backlog_url": f"http://127.0.0.1:{free_port()}"})
        self.assertIn("did not give an answer. Nothing is running at", self.ask("all", refused=True))
        with http_server(b'[{"name": "not a backlog"}]') as stranger:
            self.save("config.json", {"backlog_url": stranger})
            self.assertIn("Tell the person this, and stop.", self.ask("all", refused=True))
        (self.app / "data" / "config.json").unlink()
        self.assertIn("No Zoom Backlog server is set. Tell the person to write its address in the app's settings, [here](/apps/zoom-backlog?view=settings)", self.ask("all", refused=True))

    def test_what_a_link_holds_besides_the_place_is_not_repeated(self) -> None:
        secret = "s3cret"
        for link in (f"{PAGE}?{self.of}&token={secret}&product={self.board}", f"{PAGE}?{self.of}&token={secret}", f"{PAGE}?{self.of}&product={self.board}&item=it-feed01#{secret}"):
            with self.subTest(link):
                said = self.ask(link)
                self.assertIn(self.backlog.url, said)
                self.assertNotIn(secret, said)


    def test_a_source_a_link_names_is_read(self) -> None:
        said = self.ask(f"{PAGE}?{self.of}&product={self.board}&source={self.review}&line=1-1")
        self.assertIn("1| Maja: the feed is live.\n2| Ola: then ship.", said)
        self.assertIn("# How it is done", said)

    def test_a_pass_has_an_id_that_names_its_chat(self) -> None:
        link, run = f"{PAGE}?{self.of}&product={self.board}", r"The runId of a grooming pass that you begin now: (\S+)"
        marked = re.search(run, self.ask(link, chat="dashboard:żółw"))[1]
        self.assertRegex(marked, rf"^{self.board}-\d{{8}}-\d{{4}}-cd3b642b8$")  # as markOf in ui/src/chat.ts has it
        self.assertRegex(re.search(run, self.ask(link))[1], rf"^{self.board}-\d{{8}}-\d{{4}}$")

    def git_bash(self) -> str:
        """The folder Git Bash puts before a path that it hands to a Windows program."""
        root = self.folder / "Git Ünï"
        (root / "usr" / "bin").mkdir(parents=True, exist_ok=True)
        (root / "usr" / "bin" / "msys-2.0.dll").touch()
        return root.as_posix()

    def test_every_form_of_the_link_is_read_and_says_where_from(self) -> None:
        rest = f"/apps/zoom-backlog?{self.of}&product={self.board}"
        for link in (rest, f"{self.git_bash()}{rest}", f"https://crew.example{rest}", f"http://[::1]:5476{rest}", f"HTTP://my_pc-2:65535{rest}", f"http://192.168.1.20{rest}", f"https://xn--d-jga.example.{rest}"):
            with self.subTest(link):
                said = self.ask(link)
                self.assertIn(f"End with this link: {link.removesuffix(rest).replace('HTTP:', 'http:') if '://' in link else ''}/apps/zoom-backlog?product=", said)
                self.assertEqual(said.splitlines()[0], f"Read on this computer, from the server this computer's dashboard follows ({self.backlog.url}).")
                self.assertIn("# Price board", said)

    def test_what_is_no_link_of_the_page_is_refused_in_a_sentence_that_repeats_nothing(self) -> None:
        secret = "token=DEMO_1"
        ids = (
            "?product=", "?product=a&product=b", "?item=it-feed01", f"?product={self.board}&item=", "?product=%00", "?product=--help", "?product=" + "x" * 30_000,
            f"?product={self.board}&item=it-feed01&source={self.source}", f"?product={secret}", f"?product={self.board}&source=../x", f"?product={self.board}&item=it-a&item=it-b",
        )
        for link in (
            *(f"{PAGE}{one}" for one in ids), f"http://x.example/nonsense/apps/zoom-backlog?{secret}", f"nonsense/apps/zoom-backlog?{secret}", f"/apps/zoom-backlog/{secret}",
            f"/apps/zoom-backlog/?{self.of}&product={self.board}", f"/apps/zoom-backlog///?{self.of}", f"//apps/zoom-backlog?{self.of}", f"/apps//zoom-backlog?{self.of}", f"http://x.example//apps/zoom-backlog?{self.of}",
            "C:" + f"/NotGit/foo/apps/zoom-backlog?{self.of}", f"{self.folder.as_posix()}/apps/zoom-backlog?{self.of}", f"{self.git_bash()}/more/apps/zoom-backlog?{self.of}", f"file:///apps/zoom-backlog?{self.of}",
            f"/apps/other?{secret}", f"http://x.example:{secret}/apps/zoom-backlog", f"http://[{secret}/apps/zoom-backlog", f"//x.example/apps/zoom-backlog?{secret}", f"ftp://x.example/apps/zoom-backlog?{secret}",
        ):
            with self.subTest(link[:90]):
                said = self.ask(link, refused=True)
                self.assertEqual(len(said.splitlines()), 1, said)
                self.assertIn("ask the person for the link", said)
                self.assertEqual(re.findall(r"[.!?](?=\s|$)", said), ["."], said)
                self.assertNotIn("DEMO_1", said)

    def test_only_a_machine_and_a_port_stand_where_the_dashboards_address_does(self) -> None:
        rest = f"/apps/zoom-backlog?{self.of}&product={self.board}"
        for origin in (
            "token=DEMO_1", "me:DEMO_1@127.0.0.1:5476", "DEMO_1@crew.example", "ghp_DEMO_1DEMO_1DEMO_1DEMO_1DEMO_1DEMO_1", "x.example;DEMO_1", "DEMO_1,x.example", "DEMO_1%20x", "x.example:", "x.example:+80",
            "x.example:65536", "x.example:٣", ".", "-DEMO_1", "x..DEMO_1", "[DEMO_1]", "[::1%25DEMO_1]", "[::1]DEMO_1", "x" * 64, "DEMO_1ł", "",
        ):
            for more in ([], ["--source", self.source], ["--find", "feed"]):
                with self.subTest(origin, more=more):
                    said = self.ask(f"http://{origin}{rest}", *more, refused=True)
                    self.assertEqual(len(said.splitlines()), 1, said)
                    self.assertIn("ask the person for the link", said)
                    self.assertNotIn("DEMO_1", said)

    def test_words_it_does_not_know_are_refused_without_repeating_them(self) -> None:
        for words in (("--password=DEMO_1",), (self.page, "--token", "DEMO_1"), (self.page, "DEMO_1"), ("Price board", "--source", "x", "--from", "DEMO_1"), ("Price board", "--source", "token=DEMO_1"), ("DEMO_1",), ("Price board", "--items", "DEMO_1"), (self.page, "--server", "DEMO_1")):
            with self.subTest(words):
                self.assertNotIn("DEMO_1", self.ask(*words, refused=True))
        self.assertNotIn("DEMO_1", self.ask("--find", "DEMO_1"))

    def test_an_error_is_masked_and_the_backlog_is_printed_word_for_word(self) -> None:
        name = "Deploy --key DEMO_KEY_9 with TOKEN_2=DEMO6"
        product = self.product(name, "Ship api_key=DEMO_7.")
        self.assertIn(f"# {name} (product id {product})\nShip api_key=DEMO_7.", self.ask(product))
        masked = "Deploy --key ••• with TOKEN_2=•••"
        self.assertIn(f"{masked} ({product})", self.ask("nothing of that name", refused=True))
        self.assertIn(f"{masked} has no such item.", self.ask(product, "--items", "it-none", refused=True))
        with http_server(b'{"password=DEMO_8": 1}') as stranger:
            self.save("config.json", {"backlog_url": stranger})
            said = self.ask("anything", refused=True)
            self.assertIn("Detail: ", said)
            self.assertNotIn("DEMO", said)

    def test_it_changes_no_file_of_the_app(self) -> None:
        config = self.app / "data" / "config.json"
        for content in (b'{"backlog_url": ""}', b"{bad", b"\xff\xfe"):
            with self.subTest(content):
                config.write_bytes(content)
                before = sorted(path.name for path in config.parent.iterdir())
                said = self.ask(self.page, refused=True)
                self.assertIn("The app's settings cannot be read. Tell the person to save the server's address again", said)
                self.assertEqual((config.read_bytes(), sorted(path.name for path in config.parent.iterdir())), (content, before))


if __name__ == "__main__":
    unittest.main()
