"""Joins the texts of a long file's page ranges into the record's one text.

Each range was read by its own task and its text kept under its own key. The part that rests
last calls this (through the data module, while it holds the record's row): the parsed parts'
texts, in part order, are streamed into one temporary file, joined by a blank line and hashed
as they go, and the file is kept under the record's usual text key (`text_key`, with the
text's own SHA-256). Neither a part's text nor the whole text is ever held in memory.

Offsets are in characters (code points), as everywhere. A part's passages move by the number
of characters before that part's text in the joined text: the sizes of the parts before it,
plus two for each blank line between.
"""

import codecs
import hashlib
import tempfile
from collections.abc import Sequence
from pathlib import Path
from typing import BinaryIO

from .db import Joined, JoinTooLarge, RecordPart
from .r2 import READ_FOLDER_PREFIX
from .reader.result import Limits
from .storage import Storage, text_key

SEPARATOR = "\n\n"
"""Between the texts of two parts, as between two pages of one text (PAGE_GAP)."""
_CHUNK = 1024 * 1024


class PartTextChanged(Exception):
    """A part's stored text is not the size its row says. Our own fault, not the file's: the
    task is tried again."""


class _Sink:
    """The joined text's file and its hash, written together."""

    def __init__(self, file: BinaryIO) -> None:
        self.file = file
        self.sha = hashlib.sha256()

    def write(self, data: bytes) -> None:
        self.file.write(data)
        self.sha.update(data)


def _copy_text(path: Path, out: _Sink) -> int:
    """Streams one part's text into `out`. Returns its characters (code points)."""
    decoder = codecs.getincrementaldecoder("utf-8")(errors="strict")
    count = 0
    with path.open("rb") as file:
        while chunk := file.read(_CHUNK):
            out.write(chunk)
            count += len(decoder.decode(chunk))
    count += len(decoder.decode(b"", final=True))
    return count


def join_texts(
    storage: Storage,
    brain_id: str,
    record_id: str,
    parts: Sequence[RecordPart],
    max_chars: int = Limits().max_chars,
) -> Joined:
    """Blocking: run it in a thread. Joins the parsed parts' texts in part order, keeps the
    result under the record's text key and says where each part's text starts in it. Raises
    JoinTooLarge when the whole would pass `max_chars`, the cap of a whole read."""
    parsed = [p for p in parts if p.state == "parsed" and p.text_key]
    if not parsed:
        return Joined(None, 0, {})
    # The cap of a whole read (Limits.max_chars) holds for the whole file: each range was read
    # under it alone. The sizes are in the rows, so this is known before anything is streamed.
    if sum(p.chars or 0 for p in parsed) + len(SEPARATOR) * (len(parsed) - 1) > max_chars:
        raise JoinTooLarge(f"more than {max_chars:,} characters of text")
    gap = SEPARATOR.encode("utf-8")
    shifts: dict[int, int] = {}
    total = 0
    with tempfile.TemporaryDirectory(prefix=READ_FOLDER_PREFIX) as folder:
        target = Path(folder) / "text"
        with target.open("wb") as file:
            sink = _Sink(file)
            for index, part in enumerate(parsed):
                if index:
                    sink.write(gap)
                    total += len(SEPARATOR)
                shifts[part.n] = total
                assert part.text_key is not None
                with storage.local_copy(part.text_key) as source:
                    chars = _copy_text(source, sink)
                if part.chars is not None and chars != part.chars:
                    raise PartTextChanged(
                        f"the text of page range {part.n} has {chars} characters, "
                        f"its row says {part.chars}"
                    )
                total += chars
            file.flush()
        key = text_key(brain_id, record_id, sink.sha.hexdigest())
        storage.put_file(key, target)
    return Joined(key, total, shifts)
