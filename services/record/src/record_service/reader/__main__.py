"""For people: read one file and print what the reader found.

uv run --project services/record python -m record_service.reader <file>
"""

import argparse
import sys
from pathlib import Path

from .core import read_file
from .result import ReadResult

_STATES = {
    "parsed": "read",
    "needs_ocr": "needs text recognition (OCR)",
    "skipped": "skipped",
}
_LANGS = {"tr": "Turkish", "en": "English", "unknown": "unknown"}
_BASIS = {"stated": "stated in the file", "file": "the file's date where it came from", "none": ""}


def _safe(text: str, limit: int = 0) -> str:
    """Text from a file is shown, never obeyed: control signs cannot reach the terminal."""
    text = "".join(char if char.isprintable() else " " for char in " ".join(text.split()))
    return text if not limit or len(text) <= limit else text[:limit].rstrip() + " …"


def report(name: str, found: ReadResult, passages: int) -> str:
    size = f"{found.bytes:,} bytes"
    day = f"{found.doc_date} ({_BASIS[found.doc_date_basis]})" if found.doc_date else "not known"
    lang = _LANGS[found.lang] + (f" (sure: {found.lang_sure:.0%})" if found.lang_sure else "")
    rows = [
        ("File", _safe(name)),
        ("State", _STATES[found.state] + (f": {_safe(found.reason)}" if found.reason else "")),
        ("Kind", found.mime + (f", read as {found.encoding}" if found.encoding else "")),
        ("Size", size),
        ("SHA-256", found.sha256 or "not computed"),
        ("Title", _safe(found.title or "not stated")),
        ("Author", _safe(found.author or "not stated")),
        ("Language", lang),
        ("Date", day),
        ("Pages", str(found.pages_count)),
        ("Characters", f"{len(found.text):,}"),
        ("Passages", f"{len(found.passages):,}"),
    ]
    rows += [("Left out", _safe(note)) for note in found.cut]
    lines = [f"{label:<11}{value}" for label, value in rows]
    for number, passage in enumerate(found.passages[:passages], start=1):
        lines += [
            "",
            f"Passage {number}: {'no page' if passage.page is None else f'page {passage.page}'}, "
            f"characters {passage.start_char:,} to {passage.end_char:,}",
            f"  where: {_safe(passage.context)}",
            f"  text:  {_safe(passage.body, 240)}",
        ]
    return "\n".join(lines)


def main(arguments: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m record_service.reader",
        description="Read one file into text and passages, and print what was found.",
    )
    parser.add_argument("file", type=Path)
    parser.add_argument("--passages", type=int, default=3, help="how many passages to show")
    options = parser.parse_args(arguments)
    found = read_file(options.file)
    print(report(options.file.name, found, options.passages))
    return 0


if __name__ == "__main__":
    sys.exit(main())
