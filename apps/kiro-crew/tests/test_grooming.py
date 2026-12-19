"""When a groom counts as ended, and what the bell then says. Time is the test's own."""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from grooming import Passes, tally  # noqa: E402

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
        self.delivered = True
        self.states = {"atlas": self.product("Atlas"), "borealis": self.product("Borealis")}
        self.start()

    def product(self, name: str) -> dict:
        return {"product": {"id": name.lower(), "name": name}, "plans": {"week": {"goal": "Ship it."}}, "changes": []}

    def start(self) -> None:
        self.passes = Passes(self.file, self.ring, lambda: self.now)

    def ring(self, channel: str, title: str, body: str, *, url: str, group: str) -> bool:
        if self.delivered:
            self.rung.append(title)
        return self.delivered

    def change(self, run: str | None, *ops: dict, actor: str = "groomer", product: str = "atlas") -> None:
        changes = self.states[product]["changes"]
        at = datetime.fromtimestamp(self.now, timezone.utc).isoformat().replace("+00:00", "Z")
        changes.append({"seq": len(changes) + 1, "at": at, "actor": actor, "runId": run, "ops": list(ops), "undoneBy": None})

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

    def test_a_pass_that_never_closes_rings_after_two_quiet_minutes(self) -> None:
        self.after(0)
        self.change("r1", updated("a", status="done"))
        self.assertEqual(self.after(117), [])
        self.assertEqual(self.after(600), ["Atlas was updated: 1 finished"])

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

    def test_a_pass_that_ended_long_before_the_app_came_back_is_no_news(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.now += 3601
        self.start()
        self.assertEqual(self.after(600), [])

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
        for seq in (1, 3):
            self.states["atlas"]["changes"][seq - 1]["undoneBy"] = 9
        self.assertEqual(self.after(30), ["Atlas is groomed: 1 added"])

    def test_a_note_the_gateway_did_not_take_is_tried_again(self) -> None:
        self.after(0)
        self.change("r1", added("a"), CLOSED)
        self.delivered = False
        self.after(20)
        self.delivered = True
        self.assertEqual(self.after(60), ["Atlas is groomed: 1 added"])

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
