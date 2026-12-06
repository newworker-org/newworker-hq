"""DOCX, PPTX and XLSX written by hand into a zip, member by member, in a fixed order."""

import zipfile
from collections.abc import Iterable
from datetime import date, datetime
from xml.sax.saxutils import escape

from ..model import Block, Cell, FileSpec, Placement, Sheet
from .common import Out, as_io, column_letter, place, row_text

_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
_PKG = "http://schemas.openxmlformats.org/package/2006"
_DOC = "http://schemas.openxmlformats.org/officeDocument/2006"
_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_BASE = date(1899, 12, 30)


def _member(zf: zipfile.ZipFile, name: str, when: datetime, parts: Iterable[str | bytes]) -> None:
    info = zipfile.ZipInfo(
        name, (when.year, when.month, when.day, when.hour, when.minute, when.second)
    )
    info.compress_type = zipfile.ZIP_DEFLATED
    with zf.open(info, "w", force_zip64=True) as member:
        for part in parts:
            member.write(part.encode("utf-8") if isinstance(part, str) else part)


def _rels(*links: tuple[str, str, str]) -> str:
    rows = "".join(
        f'<Relationship Id="{i}" Type="{_DOC}/relationships/{t}" Target="{to}"/>'
        for i, t, to in links
    )
    return f'{_XML}<Relationships xmlns="{_PKG}/relationships">{rows}</Relationships>'


_CORE_REL = (
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/package/2006/relationships/'
    'metadata/core-properties" Target="docProps/core.xml"/>'
)


def _root_rels(main: str) -> str:
    return _rels(("rId1", "officeDocument", main)).replace(
        "</Relationships>", _CORE_REL + "</Relationships>"
    )


def _types(main: str, kind: str, more: str = "") -> str:
    return (
        f'{_XML}<Types xmlns="{_PKG}/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/{main}" ContentType="application/vnd.openxmlformats-officedocument.{kind}+xml"/>'
        f"{more}</Types>"
    )


def _core(title: str, author: str, created: datetime) -> str:
    stamp = created.strftime("%Y-%m-%dT%H:%M:%SZ")
    return (
        f'{_XML}<cp:coreProperties xmlns:cp="{_PKG}/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{escape(title)}</dc:title><dc:creator>{escape(author)}</dc:creator>"
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{stamp}</dcterms:created></cp:coreProperties>'
    )


# --- Word -----------------------------------------------------------------------------------


def _w_para(text: str, style: str = "") -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f'<w:p>{ppr}<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'


def write_docx(out: Out, spec: FileSpec) -> list[Placement]:
    doc = spec.doc
    assert doc is not None
    when = spec.file_date
    styles = "".join(
        f'<w:style w:type="paragraph" w:styleId="Balk{n}"><w:name w:val="heading {n}"/></w:style>'
        for n in (1, 2, 3)
    )
    body: list[str] = []
    placements: list[Placement] = []
    index = 0
    open_table: list[Block] = []

    def close_table() -> None:
        nonlocal index
        if not open_table:
            return
        index += 1
        rows = "".join(
            "<w:tr>" + "".join(f"<w:tc>{_w_para(c.text)}</w:tc>" for c in b.cells) + "</w:tr>"
            for b in open_table
        )
        body.append(f"<w:tbl>{rows}</w:tbl>")
        for r, block in enumerate(open_table, start=1):
            placements.extend(place(block, {"paragraph": index, "row": r}))
        open_table.clear()

    for block in doc.blocks:
        if block.kind == "row":
            open_table.append(block)
            continue
        close_table()
        index += 1
        style = {"h1": "Balk1", "h2": "Balk2"}.get(block.kind, "")
        text = ("- " + block.text) if block.kind == "li" else block.text
        body.append(_w_para(text, style))
        placements.extend(place(block, {"paragraph": index}))
    close_table()
    with zipfile.ZipFile(as_io(out), "w") as zf:
        _member(
            zf,
            "[Content_Types].xml",
            when,
            [
                _types(
                    "word/document.xml",
                    "wordprocessingml.document.main",
                    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-'
                    'officedocument.wordprocessingml.styles+xml"/>',
                )
            ],
        )
        _member(zf, "_rels/.rels", when, [_root_rels("word/document.xml")])
        _member(zf, "docProps/core.xml", when, [_core(doc.title, doc.author, when)])
        _member(zf, "word/_rels/document.xml.rels", when, [_rels(("rId1", "styles", "styles.xml"))])
        _member(
            zf, "word/styles.xml", when, [f'{_XML}<w:styles xmlns:w="{_W}">{styles}</w:styles>']
        )
        _member(
            zf,
            "word/document.xml",
            when,
            [f'{_XML}<w:document xmlns:w="{_W}"><w:body>', *body, "</w:body></w:document>"],
        )
    return placements


# --- PowerPoint -----------------------------------------------------------------------------


def _box(kind: str, lines: list[str]) -> str:
    holder = f'<p:nvPr><p:ph type="{kind}"/></p:nvPr>' if kind else "<p:nvPr/>"
    text = "".join(f"<a:p><a:r><a:t>{escape(line)}</a:t></a:r></a:p>" for line in lines)
    return f"<p:sp><p:nvSpPr>{holder}</p:nvSpPr><p:txBody>{text}</p:txBody></p:sp>"


def write_pptx(out: Out, spec: FileSpec) -> tuple[list[Placement], int]:
    doc = spec.doc
    assert doc is not None
    when = spec.file_date
    slides: list[tuple[str, list[Block]]] = []
    for block in doc.blocks:
        if block.kind in ("h1", "h2") or not slides:
            slides.append((block.text if block.kind in ("h1", "h2") else doc.title, []))
            if block.kind in ("h1", "h2"):
                continue
        slides[-1][1].append(block)
    placements: list[Placement] = []
    ids = "".join(f'<p:sldId id="{255 + n}" r:id="rId{n}"/>' for n in range(1, len(slides) + 1))
    with zipfile.ZipFile(as_io(out), "w") as zf:
        _member(
            zf,
            "[Content_Types].xml",
            when,
            [_types("ppt/presentation.xml", "presentationml.presentation.main")],
        )
        _member(zf, "_rels/.rels", when, [_root_rels("ppt/presentation.xml")])
        _member(zf, "docProps/core.xml", when, [_core(doc.title, doc.author, when)])
        _member(
            zf,
            "ppt/presentation.xml",
            when,
            [
                f'{_XML}<p:presentation xmlns:p="{_P}" xmlns:r="{_DOC}/relationships">'
                f"<p:sldIdLst>{ids}</p:sldIdLst></p:presentation>"
            ],
        )
        _member(
            zf,
            "ppt/_rels/presentation.xml.rels",
            when,
            [
                _rels(
                    *(
                        (f"rId{n}", "slide", f"slides/slide{n}.xml")
                        for n in range(1, len(slides) + 1)
                    )
                )
            ],
        )
        for number, (title, blocks) in enumerate(slides, start=1):
            lines = [block.text for block in blocks]
            shapes = (_box("", lines) if lines else "") + _box("title", [title])
            _member(
                zf,
                f"ppt/slides/slide{number}.xml",
                when,
                [
                    f'{_XML}<p:sld xmlns:a="{_A}" xmlns:p="{_P}"><p:cSld><p:spTree>{shapes}'
                    "</p:spTree></p:cSld></p:sld>"
                ],
            )
            for block in blocks:
                placements.extend(place(block, {"slide": number}))
    return placements, len(slides)


# --- Excel ----------------------------------------------------------------------------------


def _serial(day: date) -> int:
    return (day - _BASE).days


def _xl_cell(ref: str, cell: Cell) -> str:
    if cell.day is not None:
        return f'<c r="{ref}" s="1"><v>{_serial(cell.day)}</v></c>'
    if cell.num is not None:
        return f'<c r="{ref}"><v>{cell.num}</v></c>'
    return (
        f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{escape(cell.text)}</t></is></c>'
    )


def _sheet_parts(sheet: Sheet) -> Iterable[str]:
    yield f'{_XML}<worksheet xmlns="{_S}"><sheetData>'
    header = "".join(
        _xl_cell(f"{column_letter(c)}1", Cell(text)) for c, text in enumerate(sheet.header)
    )
    yield f'<row r="1">{header}</row>'
    batch: list[str] = []
    for r, block in enumerate(sheet.rows, start=2):
        cells = "".join(
            _xl_cell(f"{column_letter(c)}{r}", cell) for c, cell in enumerate(block.cells)
        )
        batch.append(f'<row r="{r}">{cells}</row>')
        if len(batch) == 500:
            yield "".join(batch)
            batch = []
    yield "".join(batch)
    yield "</sheetData></worksheet>"


def write_xlsx(out: Out, spec: FileSpec) -> tuple[list[Placement], int]:
    doc = spec.doc
    assert doc is not None
    when = spec.file_date
    sheets = doc.sheets
    tabs = "".join(
        f'<sheet name="{escape(s.name)}" sheetId="{n}" r:id="rId{n}"/>'
        for n, s in enumerate(sheets, start=1)
    )
    overrides = "".join(
        f'<Override PartName="/xl/worksheets/sheet{n}.xml" ContentType="application/vnd.openxmlformats-'
        'officedocument.spreadsheetml.worksheet+xml"/>'
        for n in range(1, len(sheets) + 1)
    ) + (
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-'
        'officedocument.spreadsheetml.styles+xml"/>'
    )
    placements: list[Placement] = []
    with zipfile.ZipFile(as_io(out), "w") as zf:
        _member(
            zf,
            "[Content_Types].xml",
            when,
            [_types("xl/workbook.xml", "spreadsheetml.sheet.main", overrides)],
        )
        _member(zf, "_rels/.rels", when, [_root_rels("xl/workbook.xml")])
        _member(zf, "docProps/core.xml", when, [_core(doc.title, doc.author, when)])
        _member(
            zf,
            "xl/workbook.xml",
            when,
            [
                f'{_XML}<workbook xmlns="{_S}" xmlns:r="{_DOC}/relationships"><sheets>{tabs}</sheets></workbook>'
            ],
        )
        _member(
            zf,
            "xl/_rels/workbook.xml.rels",
            when,
            [
                _rels(
                    *(
                        (f"rId{n}", "worksheet", f"worksheets/sheet{n}.xml")
                        for n in range(1, len(sheets) + 1)
                    ),
                    ("rId99", "styles", "styles.xml"),
                )
            ],
        )
        _member(
            zf,
            "xl/styles.xml",
            when,
            [
                f'{_XML}<styleSheet xmlns="{_S}"><fonts count="1"><font/></fonts>'
                '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
                '<borders count="1"><border/></borders>'
                '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0"/>'
                '<xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>'
            ],
        )
        for n, sheet in enumerate(sheets, start=1):
            _member(zf, f"xl/worksheets/sheet{n}.xml", when, _sheet_parts(sheet))
            for r, block in enumerate(sheet.rows, start=2):
                for ref in block.refs:
                    cell = block.cells[ref.col]
                    placements.append(
                        Placement(
                            ref.kind,
                            ref.id,
                            {"sheet": sheet.name, "cell": f"{column_letter(ref.col)}{r}"},
                            cell.shown(True),
                            row_text(block, True),
                        )
                    )
    return placements, len(sheets)
