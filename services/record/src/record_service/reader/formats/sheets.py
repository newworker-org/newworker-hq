"""Excel (.xlsx) through openpyxl (MIT), after the gate in ooxml.py.

One tab is one page, in the order of the tabs, hidden sheets included. A chart sheet is a
tab too: its page is empty, so the page numbers stay the tab positions a person sees. Each
row is one line, cells joined by " | ". The context line carries the sheet's name and its
header row. A column that is empty in the whole sheet is left out, and so is an empty row.

Nothing is worked out. A formula cell gives the value Excel saved with it the last time the
file was calculated. When the file holds no saved value, the formula itself is kept as text.
A copy of a shared formula that has neither its own text nor a saved value is left empty.
Links to other workbooks are not loaded and never opened.

Numbers come out as stored, not as shown: 1250.75, not "1.250,75". A date comes out as
2025-03-12. Excel keeps how a cell looks apart from what it holds, and we read what it holds.
Excel writes some signs in text as _x000D_ and the like. They are turned back into signs.

One odd cell (a number cell that holds text, a missing shared text, a broken cell address)
does not cost the workbook: that cell keeps what it holds as plain text, or is left empty.
A row number above 1,048,576 or a cell past column XFD does: Excel has no such row or
column, and openpyxl would walk every empty row up to it.

openpyxl reads rows one by one in read-only mode, so a large sheet does not sit in memory
as a grid. Reading stops at the row and cell limits, and the result says what was left out.
"""

import re
import warnings
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.utils.cell import coordinate_to_tuple
from openpyxl.worksheet import _reader as cells_reader
from openpyxl.xml.constants import SHEET_MAIN_NS

from ..passages import Block, Draft, PageDraft
from ..result import Clock, Limits, Skip
from ..tidy import one_line
from ..view import SHEETS_MAX, VIEW_COLS_MAX, VIEW_ROWS_MAX, cell_text
from .ooxml import Package

_NUMBER_LIKE = re.compile(r"^[\d\s.,%+\-/:₺$€]+$")
_HEADER_WITHIN = 10
_ESCAPED = re.compile(r"_x([0-9A-Fa-f]{4})_")
_LAST_ROW = 1_048_576
_LAST_COLUMN = 16_384  # XFD
_TEXT_TAG = f"{{{SHEET_MAIN_NS}}}t"
_RUN_TAG = f"{{{SHEET_MAIN_NS}}}r"

# --- one odd cell -------------------------------------------------------------------------
# openpyxl turns each cell into a value in one function. When that fails on one cell, the
# whole workbook fails with it. These two wrap openpyxl's own functions: on a failure the
# cell keeps the text it holds, in its place, and the row keeps its place too.
_parse_cell = cells_reader.WorkSheetParser.parse_cell
_parse_row = cells_reader.WorkSheetParser.parse_row


def _inline_text(element: Any) -> str | None:
    """The text of an inline string cell: its own text and the text of each of its runs."""
    found = element.find(cells_reader.INLINE_STRING)
    if found is None:
        return None
    pieces = [found.findtext(_TEXT_TAG) or ""]
    pieces += [run.findtext(_TEXT_TAG) or "" for run in found.findall(_RUN_TAG)]
    return "".join(pieces) or None


def _parse_cell_or_keep_it(parser: Any, element: Any) -> dict[str, Any]:
    # openpyxl may fail before it counted the cell (a bad look number) or after it: so the
    # column is counted here, from where the row stood before this cell.
    before = parser.col_counter
    try:
        return dict(_parse_cell(parser, element))
    except (ValueError, TypeError, IndexError, KeyError, OverflowError, AttributeError):
        pass
    row, column = parser.row_counter, before + 1
    if address := element.get("r"):
        try:
            row, column = coordinate_to_tuple(address)
        except (ValueError, TypeError):
            pass  # a broken address: the cell is the next one in its row
    parser.col_counter = column
    kind = element.get("t")
    if kind == "inlineStr":
        kept = _inline_text(element)
    elif kind == "s":
        kept = None  # a number into the list of shared texts says nothing without that text
    else:
        kept = element.findtext(cells_reader.VALUE_TAG)
    return {"row": row, "column": column, "value": kept, "data_type": "s", "style_id": 0}


def _parse_row_or_count_it(parser: Any, row: Any) -> Any:
    try:
        number, cells = _parse_row(parser, row)
    except ValueError:
        row.attrib.pop("r", None)  # a row number that is not one: the row is the next one
        number, cells = _parse_row(parser, row)
    if number > _LAST_ROW:
        raise Skip(f"damaged: a sheet has a row numbered {number:,}, Excel stops at {_LAST_ROW:,}")
    if any(cell["column"] > _LAST_COLUMN for cell in cells):
        raise Skip("damaged: a sheet has a cell past column XFD, the last column Excel has")
    return number, cells


cells_reader.WorkSheetParser.parse_cell = _parse_cell_or_keep_it
cells_reader.WorkSheetParser.parse_row = _parse_row_or_count_it


def _unescaped(text: str) -> str:
    """_x000D_ is a carriage return, _x005F_ an underscore. Read left to right, as Excel does."""
    return _ESCAPED.sub(lambda found: chr(int(found[1], 16)), text) if "_x" in text else text


def _shown(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float):
        return (
            str(int(value)) if value.is_integer() and abs(value) < 1e15 else format(value, ".15g")
        )
    if isinstance(value, datetime):
        at_midnight = value.time() == time(0, 0)
        return value.date().isoformat() if at_midnight else value.isoformat(" ", "minutes")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, time):
        return value.isoformat("minutes")
    return one_line(_unescaped(str(value)))


def _header(rows: list[list[str]]) -> str:
    """The first row near the top with two or more cells that are all words, not numbers."""
    for row in rows[:_HEADER_WITHIN]:
        cells = [cell for cell in row if cell]
        if len(cells) >= 2 and not any(_NUMBER_LIKE.match(cell) for cell in cells):
            return " | ".join(row).strip()
    return ""


def _without_empty_columns(rows: list[list[str]]) -> list[list[str]]:
    used = sorted({at for row in rows for at, cell in enumerate(row) if cell})
    if not used or len(used) == used[-1] + 1:
        return rows
    return [[row[at] for at in used if at < len(row)] for row in rows]


def _trimmed(rows: list[list[str]]) -> list[list[str]]:
    """Without empty cells at the end of a row, and without empty rows."""
    out: list[list[str]] = []
    for row in rows:
        while row and not row[-1]:
            row.pop()
        if row:
            out.append(row)
    return out


class _Budget:
    def __init__(self, limits: Limits) -> None:
        self.rows = limits.max_rows
        self.cells = limits.max_cells
        self.chars = limits.max_chars
        self.limits = limits

    def spent(self) -> str:
        if self.rows <= 0:
            return f"the limit of {self.limits.max_rows:,} rows"
        return f"the limit of {self.limits.max_cells:,} cells" if self.cells <= 0 else ""


def _sheet_rows(
    sheet: Any, budget: _Budget, clock: Clock
) -> tuple[list[list[str]], dict[tuple[int, int], int], bool]:
    """Rows of one sheet as text, where its formulas are, and whether reading stopped early.

    A formula is filed under its place in the sheet, with the number of the row it went into.
    """
    sheet.reset_dimensions()  # the size a file states for a sheet is not trusted
    rows: list[list[str]] = []
    formulas: dict[tuple[int, int], int] = {}
    for at_row, cells in enumerate(sheet.iter_rows()):
        if at_row % 1_000 == 0:
            clock.check()
        budget.cells -= len(cells)
        if budget.rows <= 0 or budget.cells <= 0:
            return rows, formulas, True
        row: list[str] = []
        for at_cell, cell in enumerate(cells):
            if getattr(cell, "data_type", "") == "f":
                formulas[(at_row, at_cell)] = len(rows)
            row.append(_shown(cell.value))
            budget.chars -= len(row[-1])
        if budget.chars < 0:
            raise Skip(f"too large: more than {budget.limits.max_chars:,} characters of text")
        while row and not row[-1]:
            row.pop()
        if row:
            rows.append(row)
            budget.rows -= 1
    return rows, formulas, False


@contextmanager
def _open_book(path: Path, *, data_only: bool) -> Iterator[Any]:
    """The workbook, opened from a file object. openpyxl refuses a path that does not end in
    .xlsx, and the stored copy has no ending at all (its key is the SHA-256). What kind the file
    is was decided from its bytes before this; the name of the copy says nothing. A file object
    is read from disk as it is used: a large workbook is not held in memory. The workbook and
    then the file are closed on every way out."""
    with path.open("rb") as stream:
        book = openpyxl.load_workbook(stream, read_only=True, data_only=data_only, keep_links=False)
        try:
            yield book
        finally:
            book.close()


def _put_saved_values(
    path: Path,
    rows_of: dict[int, list[list[str]]],
    formulas_of: dict[int, dict[tuple[int, int], int]],
    clock: Clock,
) -> None:
    """A second look at the sheets with formulas: the value Excel saved replaces the formula."""
    with _open_book(path, data_only=True) as book:
        for index, sheet in enumerate(book.worksheets):
            places = formulas_of.get(index)
            if not places:
                continue
            sheet.reset_dimensions()
            last = max(row for row, _ in places)
            for at_row, cells in enumerate(sheet.iter_rows()):
                if at_row % 1_000 == 0:
                    clock.check()
                if at_row > last:
                    break
                for at_cell, cell in enumerate(cells):
                    into = places.get((at_row, at_cell))
                    if into is not None and cell.value is not None:
                        rows_of[index][into][at_cell] = _shown(cell.value)
    for index, places in formulas_of.items():
        for (_, at_cell), into in places.items():
            if rows_of[index][into][at_cell] == "=":
                # A copy of a shared formula, with no text of its own and no saved value.
                rows_of[index][into][at_cell] = ""


def _read(path: Path, limits: Limits, clock: Clock) -> tuple[list[PageDraft], list[str]]:
    budget = _Budget(limits)
    labels: list[str] = []
    rows_of: dict[int, list[list[str]]] = {}  # by worksheet, counted without chart sheets
    formulas_of: dict[int, dict[tuple[int, int], int]] = {}
    tab_of: dict[int, int] = {}
    cut: list[str] = []
    with _open_book(path, data_only=False) as book:
        # openpyxl's own list of the tabs, worksheets and chart sheets in order. It has no
        # public one: book.worksheets leaves the chart sheets out.
        tabs = list(book._sheets)
        if len(tabs) > limits.max_pages:
            raise Skip(f"too large: {len(tabs):,} sheets, the limit is {limits.max_pages:,}")
        labels = [one_line(str(tab.title)) for tab in tabs]
        position = {id(tab): at for at, tab in enumerate(tabs)}
        for index, sheet in enumerate(book.worksheets):
            tab = tab_of[index] = position[id(sheet)]
            name = labels[tab]
            if budget.spent():
                cut.append(f"sheet {tab + 1} ({name}) was not read: {budget.spent()} was reached")
                continue
            rows_of[index], formulas, stopped = _sheet_rows(sheet, budget, clock)
            if formulas:
                formulas_of[index] = formulas
            if stopped:
                cut.append(
                    f"sheet {tab + 1} ({name}): only the first {len(rows_of[index]):,} rows "
                    f"were read, {budget.spent()} was reached"
                )
    if formulas_of:
        _put_saved_values(path, rows_of, formulas_of, clock)
    rows_at = {tab_of[index]: rows for index, rows in rows_of.items()}
    pages: list[PageDraft] = []
    for tab, name in enumerate(labels):
        rows = _without_empty_columns(_trimmed(rows_at.get(tab, [])))
        lines = [" | ".join(row).strip() for row in rows]
        blocks = (Block("table", "\n".join(lines), header=_header(rows)),) if rows else ()
        pages.append(PageDraft(tab + 1, blocks, label=name, own_headings=True))
    return pages, cut


def read_sheets(path: Path, package: Package, limits: Limits, clock: Clock) -> Draft:
    # The gate has already held every part to the part limit, whatever it is called, and every
    # part openpyxl may hold whole to the tag limit. Sheets and the shared strings are read
    # piece by piece, so only their size counts.
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # openpyxl's remarks on a file's quirks are not ours
            pages, cut = _read(path, limits, clock)
    except Skip:
        raise
    except Exception as error:
        raise Skip(f"damaged: this Excel file cannot be read ({type(error).__name__})") from error
    if not pages:
        raise Skip("empty: this Excel file has no sheets")
    title, author, day = package.facts()
    return Draft(pages=tuple(pages), title=title, author=author, doc_date=day, cut=tuple(cut))


def view_sheets(path: Path, clock: Clock) -> list[dict[str, Any]]:
    """Each sheet's shown values for the view: the first VIEW_ROWS_MAX rows by VIEW_COLS_MAX
    columns, `cut` true when a row or a cell was left out. A formula shows the value Excel
    saved. Chart sheets have no cells and are left out."""
    sheets: list[dict[str, Any]] = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with _open_book(path, data_only=True) as book:
            for sheet in book.worksheets[:SHEETS_MAX]:
                sheet.reset_dimensions()
                rows: list[list[str]] = []
                cut = False
                for at_row, cells in enumerate(sheet.iter_rows()):
                    if at_row % 1_000 == 0:
                        clock.check()
                    row = [cell_text(_shown(cell.value)) for cell in cells]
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
                while rows and not rows[-1]:
                    rows.pop()
                sheets.append(
                    {"name": cell_text(one_line(str(sheet.title))), "rows": rows, "cut": cut}
                )
    return sheets
