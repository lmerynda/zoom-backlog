"""Masks the secrets in what leaves this app: a bell note, an error, what the command says of one.

Rule for rule as the page's ui/src/mask.ts. Both must turn every case of tests/masked.json, the list all apps share, into
its value. What the backlog itself holds is never masked: an agent that edits it would write the mask back.

Written as JavaScript reads them: ``\\w`` and ``\\b`` of ASCII letters, ``$`` only at the end of the text.
"""

from __future__ import annotations

import re

HIDDEN = "•••"
_FLAGS = re.IGNORECASE | re.ASCII
# JavaScript's \s: also the spaces of other scripts, such as the one that does not break.
_SPACE = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _js(pattern: str, flags: int = _FLAGS) -> re.Pattern:
    """A pattern written as for JavaScript, whose ``\\s`` and ``\\S`` count every space."""
    out, inside, i = [], False, 0
    while i < len(pattern):
        part = pattern[i : i + 2] if pattern[i] == "\\" else pattern[i]
        if part == "\\s":
            part = _SPACE if inside else f"[{_SPACE}]"
        elif part == "\\S" and not inside:
            part = f"[^{_SPACE}]"
        elif part == "[" and not inside:
            inside = True
        elif part == "]" and inside and not (out and out[-1] in ("[", "[^")):
            inside = False
        out.append(part)
        i += len(pattern[i : i + 2]) if pattern[i] == "\\" else 1
    return re.compile("".join(out), flags)

# "Expected token: x" and "Unexpected token: x" are what a parser says, not secrets.
_NAME = r"[\w.-]{0,40}(?:(?<!expected )token|secret|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credential)(?:[_-]?\d{1,3})?"
# A value is quoted (with escaped quotes in it, or cut off before its end), or runs to the next space or the next key.
# In JSON inside JSON the quotes themselves are escaped: \"password\":\"...\".
_QUOTED = r'''"(?:[^"\\]|\\.)*(?:"|\\?\Z)|'(?:[^'\\]|\\.)*(?:'|\\?\Z)|\\+"[^"]*(?:"|\Z)'''
_BARE = r'''(?:[^\s"',;)}\]]|[,;)}\]](?![\s,;)}\]"']|\Z|[\w.-]+["']?[=:]))+'''
# That a secret is missing is no secret, and often the fault itself: "none" as the whole value, not the start of one.
# What is masked already stays as it is: in an address, the next parts are still to be read.
_NOTHING = rf'''(?!{HIDDEN}|(?:null|undefined|none|true|false)(?:[\s"']|\Z|[,;)}}\]](?:[\s,;)}}\]"']|\Z|[\w.-]+["']?[=:])))'''
_RULES = [
    # --key value, --ssh-key=value: not --keyring, and not a value that is the next flag.
    (_js(rf"((?<!\S)--(?:[\w-]*-)?key(?:=|\s+))(?!-)(?:{_QUOTED}|\S+)", _FLAGS), rf"\1{HIDDEN}"),
    # Authorization and cookie headers: everything after the name, to the end of the line (JavaScript's ".").
    (_js(r"""\b((?:proxy-)?authorization|(?:set-)?cookie)(["']?\s*[:=]\s*)[^\r\n\u2028\u2029]+""", _FLAGS), rf"\1\2{HIDDEN}"),
    # "Basic" and "Bearer" are plain words too: only as a header's value, or before what can only be a key.
    (_js(r"""([:=]\s*["']?(?:bearer|basic))\s+[\w.~+/=-]{8,}""", _FLAGS), rf"\1 {HIDDEN}"),
    (_js(r"\b(bearer|basic)\s+(?=\S*\d)(?=\S*[a-z])[\w.~+/=-]{16,}", _FLAGS), rf"\1 {HIDDEN}"),
    # A server says "expected token: x" too, and then x is a key: long, with a digit in it.
    (_js(r"(expected token\s*[=:]\s*)(?=\S*\d)\S{12,}", _FLAGS), rf"\1{HIDDEN}"),
    # --password=value: an argument ends at a space.
    (_js(rf"((?<!\S)--?{_NAME}=)(?:{_QUOTED}|\S+)", _FLAGS), rf"\1{HIDDEN}"),
    # NAME=value, NAME: value, "name": "value"
    (_js(rf"""({_NAME}\\*["']?\s*[=:]\s*){_NOTHING}(?:{_QUOTED}|{_BARE})""", _FLAGS), rf"\1{HIDDEN}"),
    # --password value, also one that begins with a dash
    (_js(rf"(--{_NAME}\s+)(?:{_QUOTED}|\S+)", _FLAGS), rf"\1{HIDDEN}"),
    # Well-known key shapes, whatever stands before them.
    (_js(r"\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[a-z]-[\w-]{10,}|A[KS]IA[A-Z0-9]{16}"
                r"|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*)", re.ASCII), HIDDEN),
]

# A whole address, or the query that ends one without a scheme ("GET /callback?code=...").
_ADDRESS = _js(r"""\b[a-z][a-z0-9+.-]{0,20}://[^\s"'<>\\`]+|\?(?=[^\s"'<>\\`]{0,200}=)[^\s"'<>\\`]+""", _FLAGS)
# Up to the "@"; with a password, up to the last one, for it may have "@" and "/" in it. A ":" before a port is no password.
_USER = _js(r"^(\w[\w+.-]*://)(?:[^/?#:]*:(?!\d{1,5}(?:[/?#]|\Z))[\s\S]*@|[^/?#]*@)", re.ASCII)
_PARTS = _js(r"^([^?#]*)(\?([^#]*))?(#([\s\S]*))?\Z")
# What ends the sentence around an address rather than the address.
_AFTER = ".,;:)]}"


def _mask_address(found: re.Match) -> str:
    """Nobody but whoever is asked knows which part of an address is a key: no value of its query is shown, and nobody's name or password."""
    text = found.group(0)
    length = len(text)
    while length and text[length - 1] in _AFTER:
        length -= 1
    address, end = text[:length], text[length:]
    where, _, query, _, rest = _PARTS.match(_USER.sub(rf"\1{HIDDEN}@", address, count=1)).groups()
    pairs = None if query is None else "&".join(f"{pair.split('=')[0]}={HIDDEN}" if "=" in pair else HIDDEN for pair in query.split("&"))
    return where + ("" if pairs is None else f"?{pairs}") + ("" if rest is None else f"#{HIDDEN}") + end


def mask(text: str) -> str:
    text = _ADDRESS.sub(_mask_address, text)
    for pattern, to in _RULES:
        text = pattern.sub(to, text)
    return text


# Control characters, line breaks and what turns the direction of a text.
_UNSEEN = re.compile("[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]")


def clean(text: str) -> str:
    """A text of somebody else's, such as a work's title, fit to stand in a line for an agent or a note."""
    return mask(_UNSEEN.sub(" ", text))
