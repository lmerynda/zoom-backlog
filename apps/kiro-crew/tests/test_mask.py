"""The one list of secrets that every app masks alike, wherever a text leaves this one. The page's half is ui/test/mask.test.ts."""

from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "backend"))

from backlog import ApiError  # noqa: E402
from grooming import Passes  # noqa: E402
from mask import clean  # noqa: E402

CASES = json.loads((HERE / "masked.json").read_text(encoding="utf-8"))


class MaskTest(unittest.TestCase):
    def test_every_case_of_the_list_is_masked(self) -> None:
        self.assertEqual({text: clean(text) for text in CASES}, CASES)
        self.assertEqual([clean(masked) for masked in CASES.values()], list(CASES.values()))

    def test_an_error_is_masked_whoever_words_it(self) -> None:
        for text, masked in CASES.items():
            with self.subTest(text):
                error = ApiError(500, "x", text, text)
                self.assertEqual((error.message, error.detail, str(error)), (masked, masked, masked))

    def test_the_bell_masks_the_product_and_its_goal(self) -> None:
        now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
        for text, masked in CASES.items():
            with self.subTest(text):
                rung: list[tuple[str, str]] = []
                passes = Passes(HERE / "no-such-folder" / "told.json", lambda _, title, body, **__: not rung.append((title, body)), lambda: True, lambda: now.timestamp() + 60)
                passes._save = lambda: True  # nothing is written here
                state = {"product": {"id": "p", "name": text}, "plans": {"week": {"goal": text}}, "changes": []}
                passes.see("s", {"p": state})
                change = {"seq": 1, "at": now.isoformat(), "actor": "groomer", "runId": "r", "undoneBy": None, "ops": [{"op": "source.groomed", "sourceIds": []}]}
                passes.see("s", {"p": {**state, "changes": [change]}})
                self.assertEqual(rung, [(f"{masked} is groomed: nothing to change", f"This week: {masked}")])


if __name__ == "__main__":
    unittest.main()
