"""What to do with a file of this app's own that cannot be used any more."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from mask import clean


def set_aside(path: Path, reason: Exception) -> None:
    """Keeps the damaged file under another name, so that the app goes on without it and a person can look at it."""
    kept = path.with_name(f"{path.stem}.damaged{path.suffix}")
    try:
        os.replace(path, kept)
    except FileNotFoundError:
        return  # another request was quicker
    print(f"{path.name} could not be read and was set aside as {kept.name}: {type(reason).__name__}: {clean(str(reason))}", file=sys.stderr, flush=True)
