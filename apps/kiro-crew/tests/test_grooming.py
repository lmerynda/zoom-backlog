"""When a groom counts as ended, and what the bell then says. Time is the test's own."""

from __future__ import annotations

import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from grooming import Passes, in_force, tally  # noqa: E402
from settings import server_id  # noqa: E402

REPOSITORY = Path(__file__).resolve().parents[3]
SERVER = "http://127.0.0.1:1"
CLOSED = {"op": "source.groomed", "sourceIds": ["src-1"]}


def added(item: str) -> dict:
    return {"op": "item.create", "item": {"id": item}}


def updated(item: str, **after: str) -> dict:
    return {"op": "item.update", "id": item, "before": {}, "after": after}


class PassesTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "data" / "told.json"
        self.now = 1_800_000_000.0
        self.rung: list[str] = []
        self.links: list[str] = []
        self.delivered = self.awake = True
        self.states = {"atlas": self.product("Atlas"), "borealis": self.product("Borealis")}
        self.start()

    def product(self, name: str) -> dict:
        return {"product": {"id": name.lower(), "name": name}, "plans": {"week": {"goal": "Ship it."}}, "changes": []}

    def start(self) -> None:
        self.passes = Passes(self.file, self.ring, lambda: self.awake, lambda: self.now)

    def ring(self, channel: str, title: str, body: str, *, url: str, group: str) -> bool:
        if self.delivered:
            self.rung.append(title)
            self.links.append(url)
        return self.delivered

    def change(self, run: str | None, *ops: dict, actor: str = "groomer", product: str = "atlas") -> None:
        changes = self.states[product]["changes"]
        at = datetime.fromtimestamp(self.now, timezone.utc).isoformat().replace("+00:00", "Z")
        changes.append({"seq": len(changes) + 1, "at": at, "actor": actor, "runId": run, "ops": list(ops), "undoes": None, "undoneBy": None})

    def undo(self, seq: int, product: str = "atlas") -> None:
        """Takes back a change, or an earlier undo, as the server logs it."""
        self.change(None, updated("any"), actor="user", product=product)
        changes = self.states[product]["changes"]
        changes[-1]["undoes"] = seq
        changes[seq - 1]["undoneBy"] = changes[-1]["seq"]

    def after(self, seconds: float) -> list[str]:
        """What has rung by then; the app looks every three seconds."""
        until = self.now + seconds
        while self.now < until:
            self.passes.see(SERVER, self.states)
            self.now = min(until, self.now + 3)
        self.passes.see(SERVER, self.states)
        return self.rung

    def test_a_closed_pass_rings_once_for_all_its_changes(self) -> None:
        self.after(0)
        self.change("r1", added("a"), added("b"))
        self.assertEqual(self.after(60), [])
        self.change("r1", updated("c", horizon="week"))
        self.change("r1", CLOSED)
        self.assertEqual(self.after(3), [])
        self.assertEqual(self.after(600), ["Atlas is groomed: 2 added, 1 moved"])
        self.assertEqual(self.links, [f"/apps/zoom-backlog?product=atlas&tab=changes&pass=r1&server={server_id(SERVER)}"])

    def test_a_pass_that_never_closes_does_not_ring(self) -> None:
        self.after(0)
        self.change("r1", updated("a", status="done"))
        self.assertEqual(self.after(3600), [])

    def test_a_pass_that_closes_late_rings_once_with_all_it_did(self) -> None:
        self.after(0)
        self.change("r1", updated("a", summary="x"))
        self.assertEqual(self.after(900), [])
        self.start()
        self.change("r1", added("b"), CLOSED)
        self.assertEqual(self.after(60), ["Atlas is groomed: 1 added, 1 changed"])
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added, 1 changed"])

    def test_a_pass_that_works_on_after_its_note_does_not_ring_again(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.after(30)
        self.change("r1", added("b"))
        self.after(30)
        self.start()
        self.change("r1", added("c"), CLOSED)
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_an_old_pass_stays_told_however_many_come_after_it(self) -> None:
        self.after(0)
        for n in range(12):
            self.change(f"r{n}", added("a"), CLOSED)
            self.after(9)
            self.start()
        self.change("r0", CLOSED)
        self.assertEqual(len(self.after(60)), 12)

    def test_what_was_there_at_the_first_look_never_rings(self) -> None:
        self.change("r1", added("a"), CLOSED)
        self.assertEqual(self.after(600), [])

    def test_a_persons_own_edits_never_ring(self) -> None:
        self.after(0)
        self.change(None, updated("a", horizon="week"), actor="user")
        self.change("r1", updated("a", horizon="week"), actor="user")
        self.change(None, {"op": "source.add", "source": {"id": "s"}})
        self.assertEqual(self.after(600), [])

    def test_a_restart_in_the_middle_of_a_pass_loses_nothing_and_repeats_nothing(self) -> None:
        self.after(0)
        self.change("r1", added("a"))
        self.after(3)
        self.start()
        self.change("r1", CLOSED)
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 added"])
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_a_mark_that_cannot_be_written_holds_the_note_back_and_never_doubles_it(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        with patch("grooming.os.replace", side_effect=OSError("disk full")):
            self.assertEqual(self.after(30), [])
            self.start()
            self.assertEqual(self.after(30), [])
        self.assertEqual(self.after(3), ["Atlas is groomed: 1 added"])
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_one_failed_write_is_made_again_without_a_new_change(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        with patch("grooming.os.replace", side_effect=OSError("locked")):
            self.after(6)
        self.after(6)
        self.assertEqual(json.loads(self.file.read_text(encoding="utf-8"))[SERVER]["atlas"], ["r1"])
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_a_pass_that_ended_long_before_the_app_came_back_is_no_news(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.now += 3601
        self.start()
        self.assertEqual(self.after(600), [])

    def test_a_damaged_memory_is_set_aside_and_what_has_ended_by_then_is_old(self) -> None:
        self.change("r1", added("a"), CLOSED)
        for damaged in ("{", "null", "[]", '{"s": 1}', '{"s": {"atlas": "r1"}}', '{"s": {"atlas": [1]}}', "\udcff"):
            with self.subTest(damaged), contextlib.redirect_stderr(io.StringIO()) as log:
                self.file.parent.mkdir(exist_ok=True)
                self.file.write_bytes(damaged.encode("utf-8", "surrogateescape"))
                self.start()
                self.assertEqual(self.after(10), [])
                self.assertIn("told.json could not be read and was set aside as told.damaged.json", log.getvalue())
                self.assertEqual(self.file.with_name("told.damaged.json").read_bytes(), damaged.encode("utf-8", "surrogateescape"))
                self.assertEqual(json.loads(self.file.read_text(encoding="utf-8"))[SERVER]["atlas"], ["r1"])
        self.change("r2", added("b"), CLOSED)
        self.assertEqual(self.after(10), ["Atlas is groomed: 1 added"])

    def test_two_passes_over_one_product_are_told_apart(self) -> None:
        self.after(0)
        self.change("slow", added("a"))
        self.change("quick", added("b"), CLOSED)
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 added"])
        self.change("slow", added("c"), CLOSED)
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added", "Atlas is groomed: 2 added"])

    def test_each_product_of_one_run_has_its_own_note(self) -> None:
        self.after(0)
        self.change("all", added("a"), CLOSED)
        self.change("all", CLOSED, product="borealis")
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 added", "Borealis is groomed: nothing to change"])

    def test_a_new_product_rings_from_its_first_pass(self) -> None:
        self.after(0)
        self.states["cirrus"] = self.product("Cirrus")
        self.change("r1", added("a"), CLOSED, product="cirrus")
        self.assertEqual(self.after(30), ["Cirrus is groomed: 1 added"])

    def test_undone_changes_are_not_counted_and_a_pass_undone_whole_does_not_ring(self) -> None:
        self.after(0)
        self.change("r1", added("a"))
        self.change("r1", added("b"), CLOSED)
        self.change("r2", added("c"), CLOSED)
        self.undo(1)
        self.undo(3)
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 added"])

    def test_a_change_undone_and_redone_counts(self) -> None:
        self.after(0)
        self.change("r1", updated("a", summary="x"))
        self.undo(1)
        self.undo(2)
        self.change("r1", CLOSED)
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 changed"])

    def test_what_is_in_force_is_what_the_servers_own_undo_says(self) -> None:
        self.change("r1", added("a"))
        for seq in range(1, 6):
            self.undo(seq)
            changes = self.states["atlas"]["changes"]
            # An even number of undos between a change and the last of its chain leaves it in force.
            script = ("import { undoRoot } from './src/core/undo.ts'; const all = JSON.parse(process.argv[1]);"
                      "const last = undoRoot(all.at(-1), all).depth;"
                      "console.log(JSON.stringify(all.map((one) => (last - undoRoot(one, all).depth) % 2 === 0)))")
            said = subprocess.run(["node", "--input-type=module", "-e", script, json.dumps(changes)],
                                  cwd=REPOSITORY, capture_output=True, text=True, check=True).stdout
            by_seq = {change["seq"]: change for change in changes}
            self.assertEqual([in_force(change, by_seq) for change in changes], json.loads(said))

    def test_a_note_the_gateway_did_not_take_is_tried_again(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.delivered = False
        self.after(20)
        self.delivered = True
        self.assertEqual(self.after(60), ["Atlas is groomed: 1 added"])
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_a_note_survives_a_backend_that_ends_while_the_gateway_is_away(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)

        def ended(*_: object, **__: object) -> bool:
            raise SystemExit  # the new gateway ends this backend while its note waits for an answer

        self.awake = False
        self.passes._ring = ended
        with contextlib.suppress(SystemExit):
            self.after(20)
        self.awake = True
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_going_to_another_server_and_back_repeats_nothing(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.after(30)
        self.passes.see("http://127.0.0.1:2", {"atlas": self.product("Atlas")})
        self.start()
        self.assertEqual(self.after(600), ["Atlas is groomed: 1 added"])

    def test_another_server_starts_anew(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.passes.see("http://127.0.0.1:2", self.states)
        self.now += 60
        self.passes.see("http://127.0.0.1:2", self.states)
        self.assertEqual(self.rung, [])

    def test_the_tally_counts_each_item_once(self) -> None:
        goal = {"op": "plan.set", "before": None, "after": {}}
        for ops, said in [
            ([added("a"), updated("a", horizon="week"), updated("a", status="done")], "1 added"),
            ([updated("a", title="x"), updated("a", horizon="month"), updated("b", blockedBy="c"), goal], "1 moved, 1 changed"),
            ([updated(str(n), status="dropped") for n in range(12)], "12 dropped"),
            ([updated("a", status="open")], "1 changed"),
            ([goal, CLOSED], "new goals"),
            ([CLOSED], "nothing to change"),
        ]:
            with self.subTest(said):
                self.assertEqual(tally([{"ops": ops}]), said)


if __name__ == "__main__":
    unittest.main()
