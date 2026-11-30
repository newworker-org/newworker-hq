"""For people: read files again and check that every sentence lies inside a passage.

uv run --project services/record python -m record_service.reader.cover <file or folder> ...

No model, no database, nothing is written. For each file it prints counts only: characters,
sentences, the share of sentences that lie whole inside one passage (after the fold: one case,
one space), the characters between passages, and the biggest gap. It never prints file text.

It checks the reader's cutting on the file as it is now. It is not a check of a stored Brain: the
stored text may be gone, and a changed file reads differently. Use `pnpm engine:reading-check` for
the stored passages. Together they are not a full measure of what reading lost (a table the reader
never kept leaves no sentence here to count).
"""

import argparse
import re
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from .core import read_file
from .result import ReadResult
from .sentences import sentence_spans

_BLOCK = re.compile(r"(?s).+?(?:\n\n|\Z)")


def fold(text: str) -> str:
    """One case (Turkish: I to ı, İ to i) and one space between words."""
    text = unicodedata.normalize("NFC", text).replace("İ", "i").replace("I", "ı")
    return " ".join(text.lower().split())


@dataclass(frozen=True, slots=True)
class Cover:
    chars: int
    sentences: int
    inside: int
    """Sentences that lie whole inside one passage."""
    cut_at_line: int
    """Sentences cut between two passages at a line break, each line whole (a table cut by rows)."""
    lost: int
    """The rest: a sentence with some of its words in no passage, or cut in the middle of a line."""
    gap_chars: int
    biggest_gap: int
    passages: int


def sentences_of(text: str) -> list[tuple[int, int]]:
    """Sentences as the reader cut them: block by block (blocks are told apart by a blank line)."""
    spans: list[tuple[int, int]] = []
    for block in _BLOCK.finditer(text):
        spans += [(block.start() + s, block.start() + e) for s, e in sentence_spans(block.group())]
    return spans


def cover_of(found: ReadResult) -> Cover:
    text = found.text
    bodies = [fold(p.body) for p in found.passages]
    spans = sentences_of(text)
    inside = cut_at_line = 0
    for s, e in spans:
        if any(fold(text[s:e]) in body for body in bodies):
            inside += 1
        elif all(
            any(fold(row) in body for body in bodies)
            for row in text[s:e].split("\n")
            if row.strip()
        ):
            cut_at_line += 1
    gap = biggest = reach = 0
    for p in sorted(found.passages, key=lambda p: p.start_char):
        if p.start_char > reach:
            gap += p.start_char - reach
            biggest = max(biggest, p.start_char - reach)
        reach = max(reach, p.end_char)
    # Text after the last passage counts as a gap too.
    if len(text) > reach and text[reach:].strip():
        gap += len(text) - reach
        biggest = max(biggest, len(text) - reach)
    return Cover(
        len(text),
        len(spans),
        inside,
        cut_at_line,
        len(spans) - inside - cut_at_line,
        gap,
        biggest,
        len(found.passages),
    )


def line(name: str, found: ReadResult) -> str:
    if found.state != "parsed":
        reason = found.reason or ""
        return f"{name}: {found.state}{(': ' + reason) if reason else ''}"
    c = cover_of(found)
    share = f"{100 * c.inside / c.sentences:.1f}" if c.sentences else "n/a"
    return (
        f"{name}: {c.chars} chars, {c.sentences} sentences, {c.inside} inside a passage "
        f"({share} percent), {c.cut_at_line} cut at a line break, {c.lost} not inside, "
        f"{c.passages} passages, "
        f"gaps {c.gap_chars} chars (biggest {c.biggest_gap})"
    )


def main(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m record_service.reader.cover")
    parser.add_argument("paths", nargs="+", type=Path)
    options = parser.parse_args(arguments)
    files: list[Path] = []
    for path in options.paths:
        files += sorted(p for p in path.rglob("*") if p.is_file()) if path.is_dir() else [path]
    total = inside = cut = lost = 0
    for file in files:
        found = read_file(file)
        print(line(file.name, found))
        if found.state == "parsed":
            c = cover_of(found)
            total += c.sentences
            inside += c.inside
            cut += c.cut_at_line
            lost += c.lost
    share = f"{100 * inside / total:.1f}" if total else "n/a"
    print(
        f"All: {len(files)} file(s), {total} sentences, {inside} inside a passage "
        f"({share} percent), {cut} cut at a line break, {lost} not inside"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
