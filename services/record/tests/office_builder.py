"""Writes small Word, PowerPoint and Excel files by hand, for tests. Invented content only.

The files are zip archives of XML, written here part by part without any Office library, so
the readers are tested against bytes they did not produce, and a test can swap in a hostile
part. `parts` in every builder replaces or adds parts by their name inside the file.
"""

import io
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from xml.sax.saxutils import escape

Part = str | bytes
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
_PKG = "http://schemas.openxmlformats.org/package/2006"
_DOC = "http://schemas.openxmlformats.org/officeDocument/2006"
_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def zip_bytes(parts: Mapping[str, Part], level: int = zipfile.ZIP_DEFLATED) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", level) as archive:
        for name, body in parts.items():
            archive.writestr(name, body)
    return out.getvalue()


def rels(*links: tuple[str, str, str], outside: Sequence[tuple[str, str, str]] = ()) -> str:
    rows = [
        f'<Relationship Id="{i}" Type="{_DOC}/relationships/{t}" Target="{to}"/>'
        for i, t, to in links
    ]
    rows += [
        f'<Relationship Id="{i}" Type="{_DOC}/relationships/{t}" Target="{to}" TargetMode="External"/>'
        for i, t, to in outside
    ]
    return f'{_XML}<Relationships xmlns="{_PKG}/relationships">{"".join(rows)}</Relationships>'


def _types(main: str, kind: str, more: str = "") -> str:
    return (
        f'{_XML}<Types xmlns="{_PKG}/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/{main}" ContentType="application/vnd.openxmlformats-officedocument.{kind}+xml"/>'
        f"{more}</Types>"
    )


def core(title: str | None, author: str | None, created: str | None) -> str:
    fields = ""
    if title is not None:
        fields += f"<dc:title>{escape(title)}</dc:title>"
    if author is not None:
        fields += f"<dc:creator>{escape(author)}</dc:creator>"
    if created is not None:
        fields += f'<dcterms:created xsi:type="dcterms:W3CDTF">{created}</dcterms:created>'
    return (
        f'{_XML}<cp:coreProperties xmlns:cp="{_PKG}/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
        f'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">{fields}</cp:coreProperties>'
    )


_ROOT_RELS = ("rId1", "officeDocument")
_CORE_REL = (
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/package/2006/relationships/'
    'metadata/core-properties" Target="docProps/core.xml"/>'
)


def _root_rels(main: str) -> str:
    return rels((*_ROOT_RELS, main)).replace("</Relationships>", _CORE_REL + "</Relationships>")


# --- Word ---------------------------------------------------------------------------------


def w_heading(text: str, level: int = 1) -> str:
    # The style ids are Turkish Word's ("Balk1"). The style names inside are always English.
    return f'<w:p><w:pPr><w:pStyle w:val="Balk{level}"/></w:pPr><w:r><w:t>{escape(text)}</w:t></w:r></w:p>'


def w_para(text: str, note: int | None = None) -> str:
    mark = f'<w:r><w:footnoteReference w:id="{note}"/></w:r>' if note is not None else ""
    return f'<w:p><w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r>{mark}</w:p>'


def w_table(rows: Sequence[Sequence[str]]) -> str:
    cells = "".join(
        "<w:tr>" + "".join(f"<w:tc>{w_para(cell)}</w:tc>" for cell in row) + "</w:tr>"
        for row in rows
    )
    return f"<w:tbl>{cells}</w:tbl>"


def build_docx(
    body: str,
    *,
    notes: Mapping[int, str] | None = None,
    title: str | None = None,
    author: str | None = None,
    created: str | None = None,
    parts: Mapping[str, Part] | None = None,
) -> bytes:
    styles = "".join(
        f'<w:style w:type="paragraph" w:styleId="Balk{n}"><w:name w:val="heading {n}"/></w:style>'
        for n in (1, 2, 3)
    )
    footnotes = "".join(
        f'<w:footnote w:id="{number}">{w_para(text)}</w:footnote>'
        for number, text in (notes or {}).items()
    )
    files: dict[str, Part] = {
        "[Content_Types].xml": _types(
            "word/document.xml",
            "wordprocessingml.document.main",
            '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-'
            'officedocument.wordprocessingml.styles+xml"/>'
            '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-'
            'officedocument.wordprocessingml.footnotes+xml"/>',
        ),
        "_rels/.rels": _root_rels("word/document.xml"),
        "docProps/core.xml": core(title, author, created),
        "word/document.xml": f'{_XML}<w:document xmlns:w="{_W}"><w:body>{body}</w:body></w:document>',
        "word/styles.xml": f'{_XML}<w:styles xmlns:w="{_W}">{styles}</w:styles>',
        "word/footnotes.xml": f'{_XML}<w:footnotes xmlns:w="{_W}">{footnotes}</w:footnotes>',
        "word/_rels/document.xml.rels": rels(
            ("rId1", "styles", "styles.xml"), ("rId2", "footnotes", "footnotes.xml")
        ),
    }
    files.update(parts or {})
    return zip_bytes(files)


# --- PowerPoint ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Slide:
    title: str = ""
    lines: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()
    table: tuple[tuple[str, ...], ...] = ()
    footer: str = ""


def _box(kind: str, lines: Sequence[str]) -> str:
    holder = f'<p:nvPr><p:ph type="{kind}"/></p:nvPr>' if kind else "<p:nvPr/>"
    text = "".join(f"<a:p><a:r><a:t>{escape(line)}</a:t></a:r></a:p>" for line in lines)
    return f"<p:sp><p:nvSpPr>{holder}</p:nvSpPr><p:txBody>{text}</p:txBody></p:sp>"


def _slide_xml(slide: Slide) -> str:
    shapes = ""
    if slide.lines:
        shapes += _box("", slide.lines)
    if slide.table:
        rows = "".join(
            "<a:tr>"
            + "".join(
                f"<a:tc><a:txBody><a:p><a:r><a:t>{escape(c)}</a:t></a:r></a:p></a:txBody></a:tc>"
                for c in row
            )
            + "</a:tr>"
            for row in slide.table
        )
        shapes += f'<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tblPr firstRow="1"/>{rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
    if slide.title:  # written after the other boxes on purpose: the reader must still put it first
        shapes += _box("title", [slide.title])
    if slide.footer:
        shapes += _box("ftr", [slide.footer]) + _box("sldNum", ["7"])
    return f'{_XML}<p:sld xmlns:a="{_A}" xmlns:p="{_P}"><p:cSld><p:spTree>{shapes}</p:spTree></p:cSld></p:sld>'


def build_pptx(
    slides: Sequence[Slide],
    *,
    title: str | None = None,
    author: str | None = None,
    created: str | None = None,
    parts: Mapping[str, Part] | None = None,
) -> bytes:
    ids = "".join(f'<p:sldId id="{255 + n}" r:id="rId{n}"/>' for n in range(1, len(slides) + 1))
    files: dict[str, Part] = {
        "[Content_Types].xml": _types("ppt/presentation.xml", "presentationml.presentation.main"),
        "_rels/.rels": _root_rels("ppt/presentation.xml"),
        "docProps/core.xml": core(title, author, created),
        "ppt/presentation.xml": (
            f'{_XML}<p:presentation xmlns:p="{_P}" xmlns:r="{_DOC}/relationships">'
            f"<p:sldIdLst>{ids}</p:sldIdLst></p:presentation>"
        ),
        "ppt/_rels/presentation.xml.rels": rels(
            *((f"rId{n}", "slide", f"slides/slide{n}.xml") for n in range(1, len(slides) + 1))
        ),
    }
    for n, slide in enumerate(slides, start=1):
        files[f"ppt/slides/slide{n}.xml"] = _slide_xml(slide)
        if slide.notes:
            files[f"ppt/slides/_rels/slide{n}.xml.rels"] = rels(
                ("rId1", "notesSlide", f"../notesSlides/notesSlide{n}.xml")
            )
            files[f"ppt/notesSlides/notesSlide{n}.xml"] = (
                f'{_XML}<p:notes xmlns:a="{_A}" xmlns:p="{_P}"><p:cSld><p:spTree>'
                f"{_box('sldImg', [])}{_box('body', slide.notes)}{_box('sldNum', ['7'])}"
                "</p:spTree></p:cSld></p:notes>"
            )
    files.update(parts or {})
    return zip_bytes(files)


# --- Excel --------------------------------------------------------------------------------


@dataclass(frozen=True)
class Formula:
    text: str
    saved: float | str | None = None
    """What Excel worked out the last time. None: the file was never calculated."""


@dataclass(frozen=True)
class Day:
    serial: int
    """Days since 1899-12-30, the way Excel stores a date. 45728 is 2025-03-12."""


Cell = str | int | float | Formula | Day | None


def _column(index: int) -> str:
    name = ""
    while index >= 0:
        name = chr(65 + index % 26) + name
        index = index // 26 - 1
    return name


def _cell(ref: str, value: Cell) -> str:
    if value is None:
        return ""
    if isinstance(value, Formula):
        saved = "" if value.saved is None else f"<v>{escape(str(value.saved))}</v>"
        kind = ' t="str"' if isinstance(value.saved, str) else ""
        return f'<c r="{ref}"{kind}><f>{escape(value.text)}</f>{saved}</c>'
    if isinstance(value, Day):
        return f'<c r="{ref}" s="1"><v>{value.serial}</v></c>'
    if isinstance(value, str):
        return (
            f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{escape(value)}</t></is></c>'
        )
    return f'<c r="{ref}"><v>{value}</v></c>'


def sheet_xml(
    rows: Sequence[Sequence[Cell]], merged: Sequence[str] = (), dimension: str = ""
) -> str:
    data = "".join(
        f'<row r="{r}">'
        + "".join(_cell(f"{_column(c)}{r}", v) for c, v in enumerate(row))
        + "</row>"
        for r, row in enumerate(rows, start=1)
    )
    merges = "".join(f'<mergeCell ref="{ref}"/>' for ref in merged)
    merges = f'<mergeCells count="{len(merged)}">{merges}</mergeCells>' if merged else ""
    size = f'<dimension ref="{dimension}"/>' if dimension else ""
    return f'{_XML}<worksheet xmlns="{_S}">{size}<sheetData>{data}</sheetData>{merges}</worksheet>'


def build_xlsx(
    sheets: Sequence[tuple[str, Part]],
    *,
    title: str | None = None,
    author: str | None = None,
    created: str | None = None,
    parts: Mapping[str, Part] | None = None,
) -> bytes:
    """`sheets` is a list of (tab name, sheet XML from sheet_xml)."""
    tabs = "".join(
        f'<sheet name="{escape(name)}" sheetId="{n}" r:id="rId{n}"/>'
        for n, (name, _) in enumerate(sheets, start=1)
    )
    overrides = "".join(
        f'<Override PartName="/xl/worksheets/sheet{n}.xml" ContentType="application/vnd.openxmlformats-'
        'officedocument.spreadsheetml.worksheet+xml"/>'
        for n in range(1, len(sheets) + 1)
    ) + (
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-'
        'officedocument.spreadsheetml.styles+xml"/>'
    )
    files: dict[str, Part] = {
        "[Content_Types].xml": _types("xl/workbook.xml", "spreadsheetml.sheet.main", overrides),
        "_rels/.rels": _root_rels("xl/workbook.xml"),
        "docProps/core.xml": core(title, author, created),
        "xl/workbook.xml": (
            f'{_XML}<workbook xmlns="{_S}" xmlns:r="{_DOC}/relationships"><sheets>{tabs}</sheets></workbook>'
        ),
        "xl/_rels/workbook.xml.rels": rels(
            *(
                (f"rId{n}", "worksheet", f"worksheets/sheet{n}.xml")
                for n in range(1, len(sheets) + 1)
            ),
            ("rId99", "styles", "styles.xml"),
        ),
        # Two cell looks: 0 is plain, 1 is a date (number format 14).
        "xl/styles.xml": (
            f'{_XML}<styleSheet xmlns="{_S}"><fonts count="1"><font/></fonts>'
            '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
            '<borders count="1"><border/></borders>'
            '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0"/>'
            '<xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>'
        ),
    }
    for n, (_, xml) in enumerate(sheets, start=1):
        files[f"xl/worksheets/sheet{n}.xml"] = xml
    files.update(parts or {})
    return zip_bytes(files)
