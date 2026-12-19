"""Says when a groom has ended: one bell note per pass, linking to what it changed.

A pass is the run of changes the groomer logs under one run id. It has ended when it
marked its material groomed, or when it has been quiet for a while. A person's own
edits carry no run id and never ring.

What was already told is kept in ``data/told.json``, so a restart rings nothing twice.
The first read of a server only notes where its logs stand.
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime
from pathlib import Path
from typing import Callable
from urllib.parse import urlencode

CHANNEL = "groomed"
SETTLE_SECONDS = 5  # after the closing change: the goals may still be written
QUIET_SECONDS = 120  # with no closing change: an agent thinks, or waits for an approval, between two changes
NEWS_SECONDS = 3600  # a pass that ended longer ago, while this app was not running, is no news
RETRY_SECONDS = 30


class Passes:
    def __init__(self, path: Path, ring: Callable[..., bool], clock: Callable[[], float] = time.time):
        self._path = path
        self._ring = ring
        self._clock = clock
        self._retry_at: dict[tuple[str, str], float] = {}
        self._told = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {"server": None, "products": {}}

    def see(self, server: str, states: dict[str, dict]) -> None:
        told = json.loads(json.dumps(self._told))
        if told["server"] != server:
            told = {"server": server, "products": {product: _mark(state) for product, state in states.items()}}
        for product, state in states.items():
            mark = told["products"].setdefault(product, {"seq": 0, "passes": {}})
            if mark["seq"] > len(state["changes"]):  # the product was made anew
                mark = told["products"][product] = _mark(state)
            waiting = False
            for run, changes in _news(state, mark).items():
                if self._over(product, run, changes) and self._tell(state, run, changes):
                    mark["passes"][run] = changes[-1]["seq"]
                else:
                    waiting = True
            if not waiting:
                told["products"][product] = _mark(state)
        if told != self._told:
            self._told = told
            self._save()

    def _over(self, product: str, run: str, changes: list[dict]) -> bool:
        idle = self._clock() - datetime.fromisoformat(changes[-1]["at"]).timestamp()
        return idle >= (SETTLE_SECONDS if _closed(changes) else QUIET_SECONDS) and self._clock() >= self._retry_at.get((product, run), 0)

    def _tell(self, state: dict, run: str, changes: list[dict]) -> bool:
        """True once there is nothing more to tell of this pass."""
        standing = [change for change in changes if change["undoneBy"] is None]
        idle = self._clock() - datetime.fromisoformat(changes[-1]["at"]).timestamp()
        if not standing or idle > NEWS_SECONDS:
            return True
        product, week = state["product"], state["plans"]["week"]
        title = f"{product['name']} {'is groomed' if _closed(changes) else 'was updated'}: {tally(standing)}"
        url = "/apps/zoom-backlog?" + urlencode({"product": product["id"], "tab": "changes", "pass": run})
        body = f"This week: {week['goal']}" if week else "No goal for this week yet."
        if self._ring(CHANNEL, title, body, url=url, group=f"groomed-{product['id']}"):
            return True
        self._retry_at[product["id"], run] = self._clock() + RETRY_SECONDS
        return False

    def _save(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        staged = self._path.with_suffix(".tmp")
        staged.write_text(json.dumps(self._told, indent=2) + "\n", encoding="utf-8")
        os.replace(staged, self._path)


def _mark(state: dict) -> dict:
    """Everything up to now is told; ``passes`` is for one told while another of the same product still runs."""
    return {"seq": len(state["changes"]), "passes": {}}


def _news(state: dict, mark: dict) -> dict[str, list[dict]]:
    """The groomer's changes not told yet, by pass, oldest first."""
    news: dict[str, list[dict]] = {}
    for change in state["changes"]:
        run = change["runId"]
        if run is not None and change["actor"] == "groomer" and change["seq"] > max(mark["seq"], mark["passes"].get(run, 0)):
            news.setdefault(run, []).append(change)
    return news


def _closed(changes: list[dict]) -> bool:
    return any(op["op"] == "source.groomed" for change in changes for op in change["ops"])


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
