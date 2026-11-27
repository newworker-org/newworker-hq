"""Which workers start when the record service writes an event (worker.md, loop step 7).

A worker's card says what starts it: `starts_on: [record.parsed]`. The record service may not
read another worker's card in the database, so it finds the names in the card files
(`workers/<worker>.yaml`, version 1 of each card). The database then decides, task by task:
it starts a follow-up only for a worker whose `current` card names the event
(data.md, "Follow-up tasks from the record service"). A file only says whom to ask.
"""

import re
from dataclasses import dataclass
from pathlib import Path

import yaml

from .db import WORKERS

RECORD_PARSED = "record.parsed"
"""The one event of the record service today: a file was read into text."""

WORKER_NAME = re.compile(r"^[a-z][a-z0-9-]{0,47}$")
"""The same rule as the access service's (services/access/src/model/cards.ts)."""


@dataclass(frozen=True, slots=True)
class Followers:
    workers: tuple[str, ...]
    """The workers whose card file names the event, in name order. Never parser or fetcher."""
    problems: tuple[str, ...]
    """One plain line per card file that could not be read. Such a card starts nothing."""


def followers(folder: Path | None, event: str = RECORD_PARSED) -> Followers:
    """The workers whose card file in `folder` starts on `event`. No folder: nobody."""
    if folder is None or not folder.is_dir():
        return Followers((), ())
    found: list[str] = []
    problems: list[str] = []
    for path in sorted(folder.glob("*.yaml")):
        try:
            card = yaml.safe_load(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, yaml.YAMLError) as error:
            problems.append(f"{path.name}: not read ({type(error).__name__})")
            continue
        if not isinstance(card, dict):
            problems.append(f"{path.name}: not a card")
            continue
        name = card.get("worker")
        if not isinstance(name, str) or not WORKER_NAME.match(name) or name != path.stem:
            problems.append(f"{path.name}: its worker's name is missing or is not the file's")
            continue
        starts_on = card.get("starts_on")
        if not isinstance(starts_on, list):
            continue
        if event in starts_on and name not in WORKERS:
            found.append(name)
    return Followers(tuple(found), tuple(problems))
