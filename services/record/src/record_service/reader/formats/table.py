"""CSV. Standard library only.

A CSV file is one table, so it is one page. Each row becomes one line, cells joined by " | ".
Numbers stay as written: "1.250,75" is not turned into a number, because the reader cannot
know which sign is the decimal mark. Cells are text. Nothing in them is worked out.
"""

import csv
import io
import re
from collections import Counter
from typing import Literal

from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, Skip
from ..view import VIEW_COLS_MAX, VIEW_ROWS_MAX, cell_text
from .text import clean, decode

_DELIMITERS = ";,\t|"
_NUMBER_LIKE = re.compile(r"^[\d\s.,%+\-/:₺$€]+$")


def _delimiter(sample: list[str]) -> str:
    """The sign that splits most lines into the same number of cells, more than one.

    Turkish sheets use ";" because the comma is the decimal mark. On a tie ";" wins.
    """
    best, best_score = ",", (0.0, 0)
    for candidate in _DELIMITERS:
        try:
            counts = Counter(len(row) for row in csv.reader(sample, delimiter=candidate))
        except csv.Error:
            continue
        columns, lines = counts.most_common(1)[0]
        score = (lines / len(sample), columns)
        if columns > 1 and score > best_score:
            best, best_score = candidate, score
    return best


def _rows(text: str, delimiter: str, clock: Clock, quotes: bool = True) -> list[str]:
    rows: list[str] = []
    quoting: Literal[0, 3] = csv.QUOTE_MINIMAL if quotes else csv.QUOTE_NONE
    cells_of_rows = csv.reader(io.StringIO(text), delimiter=delimiter, quoting=quoting)
    for number, cells in enumerate(cells_of_rows):
        if number % 5_000 == 0:
            clock.check()
        row = " | ".join(" ".join(cell.split()) for cell in cells).strip()
        if row.strip("| "):
            rows.append(row)
    return rows


def read_csv(data: bytes, limits: Limits, clock: Clock) -> Draft:
    raw, encoding = decode(data)
    text = clean(raw, limits)
    sample = [line for line in text.split("\n", 50)[:50] if line.strip()]
    if not sample:
        raise Skip("empty: the file has no rows")
    delimiter = _delimiter(sample)
    try:
        rows = _rows(text, delimiter, clock)
    except csv.Error:
        # A quote that never closes swallows the rest of the file. Read it again without quotes.
        try:
            rows = _rows(text, delimiter, clock, quotes=False)
        except csv.Error as error:
            raise Skip("damaged: the rows of this table cannot be told apart") from error
    if not rows:
        raise Skip("empty: the file has no rows")
    first = rows[0].split(" | ")
    has_header = len(rows) > 1 and all(cell and not _NUMBER_LIKE.match(cell) for cell in first)
    block = Block("table", "\n".join(rows), header=rows[0] if has_header else "")
    return Draft(pages=(PageDraft(1, (block,)),), encoding=encoding)


def view_csv(data: bytes, limits: Limits, clock: Clock) -> list[dict[str, object]]:
    """The table for the view: one sheet, the first VIEW_ROWS_MAX rows by VIEW_COLS_MAX columns."""
    text = clean(decode(data)[0], limits)
    sample = [line for line in text.split("\n", 50)[:50] if line.strip()]
    if not sample:
        raise Skip("empty: the file has no rows")
    delimiter = _delimiter(sample)
    rows: list[list[str]] = []
    cut = False
    try:
        for number, cells in enumerate(csv.reader(io.StringIO(text), delimiter=delimiter)):
            if number % 5_000 == 0:
                clock.check()
            row = [cell_text(" ".join(cell.split())) for cell in cells]
            while row and not row[-1]:
                row.pop()
            if len(rows) >= VIEW_ROWS_MAX:
                if row:
                    cut = True
                    break
                continue
            if len(row) > VIEW_COLS_MAX:
                row, cut = row[:VIEW_COLS_MAX], True
            rows.append(row)
    except csv.Error as error:
        raise Skip("damaged: the rows of this table cannot be told apart") from error
    while rows and not rows[-1]:
        rows.pop()
    return [{"name": "CSV", "rows": rows, "cut": cut}]
