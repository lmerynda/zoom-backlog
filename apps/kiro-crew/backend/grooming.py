"""Says when a groom has ended: one bell note per pass, linking to what it changed.

A pass is the run of changes the groomer logs under one run id. It has ended when it says
so itself, by marking its material groomed. A quiet log says nothing: the agent may be
thinking, waiting for an approval, or stopped for good. So a pass that never closes does
not ring; its changes are on the product's page all the same. A person's own edits carry
no run id and never ring.

Which passes were told is kept in ``data/told.json``, by server and product, and never
forgotten. It is written before the bell rings: a note whose mark cannot be saved waits
until it can, so neither a full disk nor a restart after it rings a pass twice. Nothing is
written while the dashboard is away: this backend may end at any moment then, and the next
one would take the pass as told.
The first read of a server only notes which passes have ended already. So does the first one after
the file was found damaged.
"""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Callable
from urllib.parse import urlencode

from mask import clean
from settings import server_id
from stored import set_aside

CHANNEL = "groomed"
SETTLE_SECONDS = 5  # after the last change of a closed pass: the goals may still be written
NEWS_SECONDS = 3600  # a pass that ended longer ago, while this app was not running, is no news
RETRY_SECONDS = 30


class Passes:
    def __init__(self, path: Path, ring: Callable[..., bool], awake: Callable[[], bool], clock: Callable[[], float] = time.time):
        self._path = path
        self._ring = ring
        self._awake = awake
        self._clock = clock
        self._retry_at: dict[tuple[str, str], float] = {}
        self._told: dict[str, dict[str, list[str]]] = _read(path)
        self._unsaved = False

    def see(self, server: str, states: dict[str, dict]) -> None:
        if server not in self._told:
            self._told[server] = {product: list(_closed(state)) for product, state in states.items()}
            self._unsaved = True
        for product, state in states.items():
            told = self._told[server].setdefault(product, [])
            for run, changes in _closed(state).items():
                if run not in told and self._due(product, run, changes):
                    self._tell(server, state, run, changes, told)
        if self._unsaved:
            self._save()

    def _due(self, product: str, run: str, changes: list[dict]) -> bool:
        return self._idle(changes) >= SETTLE_SECONDS and self._clock() >= self._retry_at.get((product, run), 0)

    def _idle(self, changes: list[dict]) -> float:
        return self._clock() - datetime.fromisoformat(changes[-1]["at"]).timestamp()

    def _tell(self, server: str, state: dict, run: str, changes: list[dict], told: list[str]) -> None:
        product, week = state["product"], state["plans"]["week"]
        by_seq = {change["seq"]: change for change in state["changes"]}
        standing = [change for change in changes if in_force(change, by_seq)]
        news = bool(standing) and self._idle(changes) <= NEWS_SECONDS
        if news and not self._awake():
            self._retry_at[product["id"], run] = self._clock() + RETRY_SECONDS
            return
        told.append(run)
        self._unsaved = True
        if not news:
            return
        if not self._save():
            told.remove(run)
            return
        url = "/apps/zoom-backlog?" + urlencode({"product": product["id"], "tab": "changes", "pass": run, "server": server_id(server)})
        body = f"This week: {clean(week['goal'])}" if week else "No goal for this week yet."
        if not self._ring(CHANNEL, f"{clean(product['name'])} is groomed: {tally(standing)}", body, url=url, group=f"groomed-{product['id']}"):
            told.remove(run)
            self._unsaved = True
            self._retry_at[product["id"], run] = self._clock() + RETRY_SECONDS

    def _save(self) -> bool:
        """Writes the marks. A write that fails is made again at the next look."""
        staged = self._path.with_suffix(".tmp")
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            staged.write_text(json.dumps(self._told, indent=2) + "\n", encoding="utf-8")
            os.replace(staged, self._path)
        except OSError as error:
            print(f"told.json was not written, the bell waits for it: {clean(str(error))}", file=sys.stderr, flush=True)
            return False
        self._unsaved = False
        return True


def _read(path: Path) -> dict[str, dict[str, list[str]]]:
    """The marks. A damaged file is set aside; the first look then takes what has ended by now as told."""
    if not path.is_file():
        return {}
    try:
        told = json.loads(path.read_text(encoding="utf-8"))
        if not all(isinstance(run, str) for products in told.values() for runs in products.values() for run in _list(runs)):
            raise TypeError("a run id is not a text")
        return told
    except (ValueError, TypeError, AttributeError) as error:
        set_aside(path, error)
        return {}


def _list(value: object) -> list:
    if not isinstance(value, list):
        raise TypeError("the runs of a product are not a list")
    return value


def _closed(state: dict) -> dict[str, list[dict]]:
    """The groomer's passes that have ended, each with all its changes, oldest first."""
    passes: dict[str, list[dict]] = {}
    for change in state["changes"]:
        if change["runId"] is not None and change["actor"] == "groomer":
            passes.setdefault(change["runId"], []).append(change)
    return {run: changes for run, changes in passes.items()
            if any(op["op"] == "source.groomed" for change in changes for op in change["ops"])}


def in_force(change: dict, by_seq: dict[int, dict]) -> bool:
    """Whether what a change did still holds: an undone one does again once its undo was undone.

    The same count as ``undoRoot`` in the repository's src/core/undo.ts, from the other end.
    """
    holds = True
    while change["undoneBy"] is not None:
        change = by_seq[change["undoneBy"]]
        holds = not holds
    return holds


def tally(changes: list[dict]) -> str:
    """What the changes did to the items, each item counted once by the most it went through: "5 added, 2 moved"."""
    kinds = ["added", "finished", "dropped", "moved", "changed"]
    best: dict[str, int] = {}
    for change in changes:
        for op in change["ops"]:
            if op["op"] == "item.create":
                item, kind = op["item"]["id"], "added"
            elif op["op"] == "item.update":
                status = op["after"].get("status")
                item = op["id"]
                kind = {"done": "finished", "dropped": "dropped"}.get(status, "moved" if "horizon" in op["after"] else "changed")
            else:
                continue
            best[item] = min(best.get(item, len(kinds)), kinds.index(kind))
    counts = [(list(best.values()).count(index), kind) for index, kind in enumerate(kinds)]
    said = ", ".join(f"{count} {kind}" for count, kind in counts if count)
    if said:
        return said
    return "new goals" if any(op["op"] == "plan.set" for change in changes for op in change["ops"]) else "nothing to change"
