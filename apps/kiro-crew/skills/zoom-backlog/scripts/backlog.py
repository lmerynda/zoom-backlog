"""Everything an agent needs to begin, from the link in a request: one command, and nothing to look up.

    backlog.py <link>            what a link to the Zoom Backlog page is about: an item, a source, a product, or every product
    backlog.py "Atlas Search"    the same by a product's name or id
    backlog.py                   every product: goals, this week's items, what is held up, what waits for grooming
    backlog.py --find "words"    the items, and the lines of the meetings, that hold all these words

It prints the server's address, where the product stands, its last decisions, its new material, the id and the link of a
grooming pass, and the rules of the work (the rest of SKILL.md). It only reads, on this computer: a link may name the
dashboard in any way it is opened. A link also says which server it is of (``&server=<id>``): one of another server than
the dashboard follows now is refused before anything is read, so whoever goes on goes on with the link. Of what it was
asked it repeats nothing but the ids of things. Two more ways in, for one product:

    backlog.py <link> --source <id> --from <line>    a source's lines from there on; a long one is cut, and says how to go on
    backlog.py <link> --items <id> <id>              these items whole, as the API has them, such as for an update's `before`

Runs on the Python of Kiro Crew: "$KIROCREW_RUNTIME_PYTHON" -I -B backlog.py ...
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from dataclasses import dataclass
from datetime import date, datetime
from ipaddress import IPv6Address
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

SKILL = Path(__file__).resolve().parents[1]
APP = SKILL.parents[1]
sys.path.insert(0, str(APP / "backend"))

from backlog import STRANGER, ApiError, BacklogServer  # noqa: E402
from mask import clean  # noqa: E402
from settings import Damaged, read_url, server_id  # noqa: E402

PAGE = "/apps/zoom-backlog"
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,199}")
SERVER_ID = re.compile(r"[0-9a-f]{8}")
LABEL = r"[A-Za-z0-9](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9])?"
MACHINE = re.compile(rf"(?=.{{1,254}}$)({LABEL}(?:\.{LABEL})*\.?|\[([0-9A-Fa-f:.]+)\])(?::[0-9]{{1,5}})?")
ROOM = 28_000  # characters of one answer; a shell tool cuts longer ones off in the middle
DECISIONS = 20
HORIZONS = {"week": "This week", "month": "This month", "later": "Later"}


class Stop(Exception):
    """Why there is nothing to print, and what to do about it."""


class Words(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # `message` holds the words themselves, which may be anything
        print("The command does not know these words. It takes a link, or a product's name in quotes; --help lists the rest.")
        self.exit(1)


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    parser = Words(allow_abbrev=False, description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("about", nargs="?", default="", help="a link to the page, or a product's name or id")
    parser.add_argument("--find", metavar="WORDS")
    parser.add_argument("--source", metavar="ID")
    parser.add_argument("--items", metavar="ID", nargs="+")
    parser.add_argument("--from", dest="start", type=int, default=1, metavar="LINE")
    asked = parser.parse_args()
    try:
        print(answer(asked))
    except Stop as stop:
        print(stop)
        return 1
    except ApiError as error:
        print(f"The Zoom Backlog server did not give an answer. {error.message}{f'{chr(10)}Detail: {error.detail}' if error.detail else ''}\nTell the person this, and stop.")
        return 1
    except (KeyError, TypeError) as error:
        print(f"{STRANGER}\nDetail: {type(error).__name__}: {clean(str(error))}\nTell the person this, and stop.")
        return 1
    except Exception as error:  # an agent can do nothing with a traceback, and it may hold what was asked
        print(f"The command could not finish ({type(error).__name__}). Tell the person this, and stop.")
        return 1
    return 0


def answer(asked: argparse.Namespace) -> str:
    link = read_link(asked.about)
    origin, place = link or ("", {})
    server = BacklogServer(the_server(place.get("server")))
    page = Page(origin, server_id(server.base))
    try:
        said = read(asked, link is not None, place, server, page)
    except ApiError as error:
        if link and error.code == "not_found" and not asked.source:
            raise Stop(GONE) from None
        raise
    return f"Read on this computer, from the server this computer's dashboard follows ({server.base}).\n{said}"


def read(asked: argparse.Namespace, linked: bool, place: dict[str, str], server: BacklogServer, page: Page) -> str:
    if asked.find:
        return find(server, asked.find, page)
    if "product" not in place if linked else asked.about.strip().lower() in ("", "all"):
        return with_rules(overview(server, page))
    product = place["product"] if linked else pick(server.get(), asked.about.strip())
    if asked.source:
        if not ID.fullmatch(asked.source):
            raise Stop("That is not the id of a source. The ids stand in what this command prints for the product.")
        return numbered(server.get(product, "sources", asked.source), asked.start, ROOM, page.to(product=product))
    state = server.get(product)
    if "item" in place and not any(one["id"] == place["item"] for one in state["items"]):
        raise Stop(GONE)
    if asked.items:
        return "\n".join(json.dumps(whole(state, one), ensure_ascii=False) for one in asked.items)
    if "item" in place:
        return with_rules(item_page(server, state, place["item"], page))
    if "source" in place:
        text = numbered(server.get(product, "sources", place["source"]), 1, ROOM // 2, page.to(product=product))
        return with_rules("\n".join([*head(server, state, page), "", "# The source of the link", text]))
    return product_page(server, state, page)


@dataclass(frozen=True)
class Page:
    """The page in the dashboard: ``origin`` as the link had it ('' for a short one), ``server`` the id every link ends with."""

    origin: str
    server: str

    def to(self, **place: str) -> str:
        return f"{self.origin}{PAGE}?{urlencode({**place, 'server': self.server})}"


def read_link(about: str) -> tuple[str, dict[str, str]] | None:
    """The origin of a link to the page ('' for a short one) and what it names; None for words that are no link."""
    if not ("://" in about or about.startswith("/") or "/apps/" in about or re.match(r"[A-Za-z]:[\\/]", about)):
        return None
    try:
        link = urlsplit(about)
        link.port  # noqa: B018 - raises for one that is no number
        asked = parse_qs(link.query, keep_blank_values=True)
    except ValueError:
        raise Stop(NO_LINK) from None
    full = link.scheme in ("http", "https") and is_machine(link.netloc)
    if len(link.scheme) == 1 and not link.netloc and link.path.endswith(PAGE):
        # Git Bash puts its own folder before a short link that it hands to a Windows program.
        ours = (Path(f"{link.scheme}:{link.path.removesuffix(PAGE)}/") / "usr" / "bin" / "msys-2.0.dll").is_file()
    else:
        ours = link.path == PAGE and (full or not (link.scheme or link.netloc or about.startswith("//")))
    if not ours:
        raise Stop(NO_LINK)
    place = {name: asked[name] for name in ("product", "item", "source") if name in asked}
    if any(len(ids) > 1 or not ID.fullmatch(ids[0]) for ids in place.values()) or (place and "product" not in place) or {"item", "source"} <= set(place):
        raise Stop("This link does not name one product, item or source the way the page does, so ask the person for the link again.")
    of = asked.get("server", [])
    if len(of) != 1 or not SERVER_ID.fullmatch(of[0]):
        raise Stop("This link does not say which Zoom Backlog server it is of (server=…), so ask the person for the link again, as the page's address has it.")
    origin = f"{link.scheme}://{link.netloc}" if full else ""
    return origin, {**{name: ids[0] for name, ids in place.items()}, "server": of[0]}


def is_machine(authority: str) -> bool:
    """Whether a link's ``authority`` is a machine's name or address, a port after it or not: all of it that an answer repeats."""
    found = MACHINE.fullmatch(authority)
    if not found or clean(found[1]) != found[1]:
        return False
    try:
        return found[2] is None or bool(IPv6Address(found[2]))
    except ValueError:
        return False


NO_LINK = f"This is not a link to the Zoom Backlog page ({PAGE}), so ask the person for the link, or run the command with the product's name."
GONE = "The product, item or source of this link is not on the server any more, so tell the person that, and stop."


def the_server(meant: str | None) -> str:
    """The address in use, unless the link is of another server than that (``meant``, its id; None without a link)."""
    try:
        now = read_url(APP / "data")
    except Damaged:
        raise Stop(f"The app's settings cannot be read. Tell the person to save the server's address again, [here]({PAGE}?view=settings), and stop.") from None
    if now is None:
        raise Stop(f"No Zoom Backlog server is set. Tell the person to write its address in the app's settings, [here]({PAGE}?view=settings), and stop.")
    if meant is not None and meant != server_id(now):
        raise Stop(f"This link is of another Zoom Backlog server than the one the page follows now ({now}), so nothing was read: ask the person which one is meant.")
    return now


def pick(summaries: list[dict], wanted: str) -> str:
    """The id of the product called ``wanted``: by id, by name, else the only one whose name holds every word."""
    products = [entry["product"] for entry in summaries]
    for fits in (
        lambda one: one["id"] == wanted,
        lambda one: one["name"].casefold() == wanted.casefold(),
        lambda one: holds(one["name"], wanted),
    ):
        found = [one for one in products if fits(one)]
        if len(found) == 1:
            return found[0]["id"]
    names = ", ".join(f"{clean(one['name'])} ({one['id']})" for one in (found or products)) or "none"
    raise Stop(f"{'More than one product fits' if found else 'There is no product of that name'}. {'These fit' if found else 'The products'}: {names}. Ask the person which one is meant.")


def holds(text: str, words: str) -> bool:
    return all(word in text.casefold() for word in words.casefold().split())


# ── Every product ───────────────────────────────────────────────────────────


def overview(server: BacklogServer, page: Page) -> str:
    states = [server.get(entry["product"]["id"]) for entry in server.get()]
    items = {f"{state['product']['id']}/{item['id']}": item for state in states for item in state["items"]}
    out = [f"# Every product ({len(states)})", f"Server ($BASE below): {server.base}", f"Today: {today()}"]
    for state in states:
        product = state["product"]
        fresh = [source for source in state["sources"] if not source["groomed"]]
        out += ["", f"## {product['name']} (product id {product['id']})", f"Link: {page.to(product=product['id'])}", *goals(state)]
        if fresh:
            out.append(f"Waits for grooming: {len(fresh)} new, " + "; ".join(f"{one['title']} ({one['lineCount']} lines)" for one in fresh))
        for item in sorted((one for one in state["items"] if one["status"] == "open" and one["horizon"] == "week" and one["kind"] == "item"), key=rank):
            out.append(f"- this week: {item['title']} [{item['id']}]{waits(item, product['id'], items)}")
    out += ["", "To groom or change one of them, run this command with its link first: it gives the id of the pass too.", f"End with a link to what your answer is about, such as {page.to()}"]
    return "\n".join(out)


def goals(state: dict) -> list[str]:
    said = []
    for horizon, name in (("week", "Week goal"), ("month", "Month goal")):
        plan = state["plans"][horizon]
        if plan is None:
            said.append(f"{name}: none yet")
        else:
            ended = f", ENDED: plan the next {7 if horizon == 'week' else 30} days" if plan["to"] < today() else ""
            said.append(f"{name} ({plan['from']} to {plan['to']}{ended}): {plan['goal']}")
    return said


def waits(item: dict, product: str, items: dict[str, dict]) -> str:
    """What an open item still waits for. ``items`` by ``<product>/<item>``."""
    refs = [ref if "/" in ref else f"{product}/{ref}" for ref in item["blockedBy"]]
    held = [f"{items[ref]['title']} [{ref}]" for ref in refs if ref in items and items[ref]["status"] == "open"]
    return f" — HELD UP by {'; '.join(held)}" if held else ""


# ── A product ───────────────────────────────────────────────────────────────


def product_page(server: BacklogServer, state: dict, page: Page) -> str:
    product = state["product"]
    known = with_others(server, state)
    for brief in (0, 1, 2):  # a large product: first the far items lose their summaries, then all of them
        top = with_rules("\n".join([*head(server, state, page), *item_lines(state, known, brief, page), "", *decisions(state)]))
        if len(top) <= ROOM * 3 // 4:
            break
    fresh = [source for source in state["sources"] if not source["groomed"]]
    if not fresh:
        return f"{top}\n\n# New material\nNone: everything in {product['name']} is groomed. Its sources: {sources(state)}"
    out, room = [top, "", f"# New material ({len(fresh)} not groomed yet). Read all of it before you change anything."], ROOM - len(top)
    for meta in fresh:
        text = numbered(server.get(product["id"], "sources", meta["id"]), 1, max(room // len(fresh), 600), page.to(product=product["id"]))
        out += ["", text]
    return "\n".join(out)


def head(server: BacklogServer, state: dict, page: Page) -> list[str]:
    product = state["product"]
    return [
        f"# {product['name']} (product id {product['id']})", product["vision"],
        f"Server ($BASE below): {server.base}", f"Today: {today()}", *goals(state),
        f"The plans as the API has them: {json.dumps(state['plans'], ensure_ascii=False)}",
        f"The runId of a grooming pass that you begin now: {product['id']}-{datetime.now():%Y%m%d-%H%M}{chat_mark()}",
        f"End with this link: {page.to(product=product['id'])} — after a grooming pass with &tab=changes&pass=<runId> added.",
    ]


def chat_mark() -> str:
    """The end of a pass's id that says which chat made it, for the tab beside that chat (``markOf`` in ui/src/chat.ts)."""
    chat = os.environ.get("KIROCREW_SESSION_KEY", "")
    total = 0x811C9DC5  # FNV-1a
    for byte in chat.encode("utf-8"):
        total = (total ^ byte) * 0x01000193 & 0xFFFFFFFF
    return f"-c{total:08x}" if chat else ""


def with_others(server: BacklogServer, state: dict) -> dict[str, dict]:
    """The product's items and those of every product it waits for, by ``<product>/<item>``."""
    items = {state["product"]["id"]: state["items"]}
    for ref in (ref for item in state["items"] for ref in item["blockedBy"] if "/" in ref):
        other = ref.split("/")[0]
        if other not in items:
            items[other] = server.get(other)["items"]
    return {f"{product}/{item['id']}": item for product, some in items.items() for item in some}


def item_lines(state: dict, known: dict[str, dict], brief: int, page: Page) -> list[str]:
    product = state["product"]["id"]
    still = [item for item in state["items"] if item["status"] == "open"]
    quarters = sorted({item["horizon"] for item in still} - set(HORIZONS))
    out = ["", "# Items", "[id] title — summary. “in” names the epic, “from” the source and its lines. Whole, with the quotes: this command with " + f'"{page.to(product=product)}" --items <id> <id>.']
    for horizon in ("week", "month", *quarters, "later"):
        here = sorted((item for item in still if item["horizon"] == horizon), key=rank)
        out += ["", f"## {HORIZONS.get(horizon, horizon)} (horizon “{horizon}”)"] + ([] if here else ["nothing"])
        for item in here:
            epic = f", in {item['parentId']}" if item["parentId"] else ""
            quoted = ", ".join(f"{one['sourceId']}:{one['from']}-{one['to']}" for one in item["evidence"]) or "nobody"
            summary = "" if brief == 2 or (brief == 1 and horizon not in ("week", "month")) else f" — {item['summary']}"
            out.append(f"- [{item['id']}] {'EPIC ' if item['kind'] == 'epic' else ''}{item['title']}{summary} (rank {item['rank']}{epic}, from {quoted}){waits(item, product, known)}")
    closed = [item for item in state["items"] if item["status"] != "open"]
    return [*out, "", "## Done or dropped", *([f"- [{item['id']}] {item['title']} ({item['status']})" for item in closed] or ["nothing"])]


def decisions(state: dict) -> list[str]:
    out = [f"# The last {DECISIONS} changes, the latest first. What a person made or undid is a decision: never redo or reword it."]
    for change in state["changes"][::-1][:DECISIONS]:
        undone = f" — UNDONE by {change['undoneBy']}" if change["undoneBy"] else ""
        who = "a person" if change["actor"] == "user" else f"a pass ({change['runId']})"
        out.append(f"- {change['seq']}, {change['at'][:10]}, {who}: {change['reason']}{undone}")
    return out if state["changes"] else [*out, "none"]


def sources(state: dict) -> str:
    return "; ".join(f"{one['title']} ({one['id']}, {one['occurredOn']}, {one['lineCount']} lines)" for one in state["sources"]) or "none"


def numbered(source: dict, start: int, room: int, link: str) -> str:
    """The lines from ``start`` on that fit in ``room``, then the command for the rest."""
    lines = source["lines"]
    if not 1 <= start <= len(lines):
        raise Stop(f"{clean(source['title'])} has the lines 1 to {len(lines)}.")
    out = [f"## {source['title']} ({source['id']}, {source['kind']} of {source['occurredOn']}, {len(lines)} lines)"]
    for number, line in enumerate(lines[start - 1:], start):
        if room - len(line) < 0 and number > start:
            return "\n".join([*out, f"… not the end: the lines {number} to {len(lines)} come with: \"{link}\" --source {source['id']} --from {number}"])
        room -= len(line) + 6
        out.append(f"{number}| {line}")
    return "\n".join(out)


# ── An item ─────────────────────────────────────────────────────────────────


def whole(state: dict, wanted: str) -> dict:
    for item in state["items"]:
        if item["id"] == wanted:
            return item
    raise Stop(f"{clean(state['product']['name'])} has no such item. Tell the person, and stop.")


def item_page(server: BacklogServer, state: dict, wanted: str, page: Page) -> str:
    product = state["product"]["id"]
    item = whole(state, wanted)
    states = {entry["product"]["id"]: server.get(entry["product"]["id"]) for entry in server.get()}
    items = {f"{one}/{other['id']}": other for one, whole in states.items() for other in whole["items"]}
    full = lambda other, ref: ref if "/" in ref else f"{other}/{ref}"  # noqa: E731
    holding = [f"{other['title']} [{ref}]" for ref, other in items.items()
               if other["status"] == "open" and f"{product}/{wanted}" in [full(ref.split("/")[0], one) for one in other["blockedBy"]]]
    out = [
        f"# {item['title']}", f"In {state['product']['name']} (product id {product}): {state['product']['vision']}",
        f"Server ($BASE below): {server.base}", f"Today: {today()}", *goals(state), f"End with this link: {page.to(product=product, item=wanted)}",
        "", "# The item, as the API has it", json.dumps(item, ensure_ascii=False),
    ]
    if item["parentId"]:
        epic = items[f"{product}/{item['parentId']}"]
        out.append(f"Its epic: {epic['title']} [{epic['id']}] — {epic['summary']}")
    if item["kind"] == "epic":
        out += ["Its items:", *(f"- [{one['id']}] {one['title']} ({one['status']}, {one['horizon']})" for one in state["items"] if one["parentId"] == wanted)]
    for ref in item["blockedBy"]:
        other = items[full(product, ref)]
        out.append(f"Waits for: {other['title']} [{full(product, ref)}] ({other['status']}, {other['horizon']})")
    out += [f"Holds up: {one}" for one in holding]
    out += ["", "# Where it comes from"]
    for one in item["evidence"]:
        source = server.get(product, "sources", one["sourceId"])
        around = range(max(one["from"] - 3, 1), min(one["to"] + 3, len(source["lines"])) + 1)
        lines = f"{one['from']}-{one['to']}"
        out += [f"{source['title']}, {source['kind']} of {source['occurredOn']} ({page.to(product=product, source=source['id'], line=lines)}):",
                *(f"{'>' if one['from'] <= number <= one['to'] else ' '} {number}| {source['lines'][number - 1]}" for number in around)]
    out += ["", "# What happened to it"]
    for change in state["changes"][::-1]:
        if any(op.get("id") == wanted or op.get("item", {}).get("id") == wanted for op in change["ops"]):
            undone = f" — UNDONE by {change['undoneBy']}" if change["undoneBy"] else ""
            out.append(f"- {change['seq']}, {change['at'][:10]}, {'a person' if change['actor'] == 'user' else 'a pass'}: {change['reason']}{undone}")
    return "\n".join(out)


# ── Words ───────────────────────────────────────────────────────────────────


def find(server: BacklogServer, words: str, page: Page) -> str:
    out, room = ["# Where these words are in the backlog", f"Link an item as [words]({PAGE}?product=<product>&item=<item>&server={page.server}), a line as [words]({PAGE}?product=<product>&source=<source>&line=<line>-<line>&server={page.server})."], ROOM
    for entry in server.get():
        state = server.get(entry["product"]["id"])
        found = [f"- item {one['id']}: {one['title']} — {one['summary']} " + " ".join(f"({quote['sourceId']}, line {quote['from']}: “{quote['quote']}”)" for quote in one["evidence"])
                 for one in state["items"] if holds(" ".join([one["title"], one["summary"], *(quote["quote"] for quote in one["evidence"])]), words)]
        for meta in state["sources"]:
            found += [f"- source {meta['id']} ({meta['title']}, {meta['occurredOn']}), line {number}: {line}"
                      for number, line in enumerate(server.get(state["product"]["id"], "sources", meta["id"])["lines"], 1) if holds(line, words)]
        if found:
            out += ["", f"## {state['product']['name']} (product {state['product']['id']})", *found]
    text = "\n".join(out if len(out) > 2 else [*out, "", "Nowhere. Try fewer words, or others that mean the same."])
    return text if len(text) <= room else text[:room] + "\n… and more. Ask for more words at once."


# ── The rules ───────────────────────────────────────────────────────────────


def with_rules(text: str) -> str:
    """The text, then the part of SKILL.md that says how the work is done. How to run this command is behind the agent by now."""
    rules = (SKILL / "SKILL.md").read_text(encoding="utf-8")
    return f"{text}\n\n# How it is done\n\n{rules[rules.index('## Calling the API'):].strip()}"


def today() -> str:
    return date.today().isoformat()


def rank(item: dict) -> tuple:
    return item["rank"], item["title"]


if __name__ == "__main__":
    sys.exit(main())
