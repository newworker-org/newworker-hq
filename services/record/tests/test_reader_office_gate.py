"""The gate in front of the Office readers: what it takes as XML, and which parts it holds.

The XML parser itself is the judge here. Whatever bytes expat reads as XML with a DTD, the
gate must refuse, wherever in the file they sit and whatever the file's own lists call them.
"""

import os
import xml.dom.minidom
from pathlib import Path
from xml.etree import ElementTree

import pytest
from office_builder import (
    Slide,
    build_docx,
    build_pptx,
    build_xlsx,
    rels,
    sheet_xml,
    w_para,
)
from reader_checks import check_result

from record_service.reader import Limits, ReadResult, read_file

pytestmark = pytest.mark.usefixtures("no_network")

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
P = "http://schemas.openxmlformats.org/presentationml/2006/main"
DOC = "http://schemas.openxmlformats.org/officeDocument/2006"
PKG = "http://schemas.openxmlformats.org/package/2006"
DTD = '<!DOCTYPE x [<!ENTITY ic "ORNEK-IC-VARLIK">]>'
DTD_REASON = (
    "refused: a part of this file holds a document type definition (DTD). "
    "Office files never have one, and it is a known way to attack a reader"
)


def read(tmp_path: Path, name: str, data: bytes, limits: Limits | None = None) -> ReadResult:
    path = tmp_path / name
    path.write_bytes(data)
    found = read_file(path, limits=limits)
    check_result(found, limits)
    return found


def expat_reads(part: bytes) -> bool:
    """Do both parsers the libraries use (ElementTree and minidom, both on expat) take it?"""
    try:
        ElementTree.fromstring(part)
        xml.dom.minidom.parseString(part)
    except Exception:
        return False
    return True


def variants(body: str) -> list[bytes]:
    """The same XML with a DTD, written every way a person or a program might try."""
    out: list[bytes] = []
    for lead in ("", " ", "\n", "\t", "\r\n", " \n\t\r\n "):
        for declared in ("", '<?xml version="1.0"?>', '<?xml version="1.0" encoding="{}"?>'):
            for encoding, mark in [
                ("utf-8", b""),
                ("utf-8", b"\xef\xbb\xbf"),
                ("utf-16-le", b""),
                ("utf-16-be", b""),
                ("utf-16-le", b"\xff\xfe"),
                ("utf-16-be", b"\xfe\xff"),
                ("iso-8859-9", b""),
                ("windows-1254", b""),
            ]:
                name = "UTF-16" if encoding.startswith("utf-16") else encoding
                for before in ("", "<!-- Örnek not -->", '<?ornek talimat="evet"?>'):
                    text = lead + declared.format(name) + before + DTD + body
                    out.append(mark + text.encode(encoding))
    return out


WORD_BODY = f'<w:document xmlns:w="{W}"><w:body>{w_para("Örnek &ic; metin.")}</w:body></w:document>'


def test_whatever_expat_reads_with_a_dtd_the_gate_refuses(tmp_path: Path) -> None:
    taken = 0
    for number, part in enumerate(variants(WORD_BODY)):
        if not expat_reads(part):
            continue  # expat refuses these bytes itself: nothing behind the gate would read them
        taken += 1
        found = read(tmp_path, "yol.docx", build_docx("", parts={"word/document.xml": part}))
        assert (found.state, found.reason) == ("skipped", DTD_REASON), (number, part[:40])
    # Leading space in UTF-16 without a mark was how the old gate was passed. It is in here.
    assert expat_reads((" " + DTD + WORD_BODY).encode("utf-16-le"))
    assert taken > 100


@pytest.mark.parametrize("encoding", ["utf-16-le", "utf-16-be"])
@pytest.mark.parametrize("lead", [" ", "\n", "\t", "\r\n"])
def test_utf16_without_a_mark_after_white_space_is_still_xml_to_the_gate(
    tmp_path: Path, encoding: str, lead: str
) -> None:
    """The old gate let these pass: no mark, and a space where it looked for "<"."""
    part = (lead + DTD + WORD_BODY).encode(encoding)
    found = read(tmp_path, "bosluk.docx", build_docx("", parts={"word/document.xml": part}))
    assert (found.state, found.reason) == ("skipped", DTD_REASON)
    slide = (
        f'{lead}{DTD}<p:sld xmlns:a="{A}" xmlns:p="{P}"><p:cSld><p:spTree><p:sp><p:nvSpPr>'
        "<p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Örnek &ic;</a:t></a:r></a:p></p:txBody>"
        "</p:sp></p:spTree></p:cSld></p:sld>"
    ).encode(encoding)
    deck = build_pptx([Slide("x")], parts={"ppt/slides/slide1.xml": slide})
    assert read(tmp_path, "bosluk.pptx", deck).reason == DTD_REASON
    sheet = (
        f'{lead}{DTD}<worksheet xmlns="{S}"><sheetData><row r="1"><c r="A1" t="inlineStr">'
        "<is><t>Örnek &ic;</t></is></c></row></sheetData></worksheet>"
    ).encode(encoding)
    book = build_xlsx([("Örnek", sheet)])
    assert read(tmp_path, "bosluk.xlsx", book).reason == DTD_REASON


def test_tags_in_utf16_after_a_space_are_counted_too(tmp_path: Path) -> None:
    one = "<w:p><w:r><w:t>a</w:t></w:r></w:p>"
    part = (" " + f'<w:document xmlns:w="{W}"><w:body>{one * 2_000}</w:body></w:document>').encode(
        "utf-16-le"
    )
    data = build_docx("", parts={"word/document.xml": part})
    found = read(tmp_path, "sik.docx", data, Limits(max_xml_tags=10_000))
    assert found.state == "skipped"
    assert (found.reason or "").startswith("too large: this Word file is built from 12,0")


# --- parts the file's own lists lead to ---------------------------------------------------


def types(*overrides: tuple[str, str]) -> str:
    rows = "".join(
        f'<Override PartName="/{name}" ContentType="{kind}"/>' for name, kind in overrides
    )
    return (
        f'<Types xmlns="{PKG}/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.'
        'relationships+xml"/>'
        f'<Default Extension="xml" ContentType="application/xml"/>{rows}</Types>'
    )


def root_rels(main: str) -> str:
    return rels(("rId1", "officeDocument", main))


SPREAD = "application/vnd.openxmlformats-officedocument.spreadsheetml"
BOOK_TYPE = f"{SPREAD}.sheet.main+xml"
STRINGS_TYPE = f"{SPREAD}.sharedStrings+xml"
SHEET_TYPE = f"{SPREAD}.worksheet+xml"


def moved_workbook(sheet: str, strings: str | None = None) -> bytes:
    """The workbook at xl/b.bin, where its content type sends openpyxl. The usual one is a decoy."""
    book = (
        f'<workbook xmlns="{S}" xmlns:r="{DOC}/relationships"><sheets>'
        '<sheet name="Örnek" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    overrides = [("xl/b.bin", BOOK_TYPE), ("xl/sayfa.bin", SHEET_TYPE)]
    files: dict[str, str] = {
        "xl/b.bin": book,
        "xl/_rels/b.bin.rels": rels(("rId1", "worksheet", "sayfa.bin")),
        "xl/sayfa.bin": sheet,
        "_rels/.rels": root_rels("xl/b.bin"),
    }
    if strings is not None:
        overrides.append(("xl/s.bin", STRINGS_TYPE))
        files["xl/s.bin"] = strings
    files["[Content_Types].xml"] = types(*overrides)
    return build_xlsx([("Yem", sheet_xml([["yem"]]))], parts=files)


def moved_word(document: str) -> bytes:
    """The main text at main/d.xml, where _rels/.rels sends mammoth. The usual name is a decoy."""
    return build_docx(
        w_para("yem"),
        parts={
            "main/d.xml": document,
            "_rels/.rels": root_rels("main/d.xml"),
            "main/_rels/d.xml.rels": rels(),
        },
    )


def moved_slide(slide: str) -> bytes:
    """A slide at ppt/s/x.bin, where the deck's list of links sends our reader."""
    return build_pptx(
        [Slide("yem")],
        parts={
            "ppt/s/x.bin": slide,
            "ppt/_rels/presentation.xml.rels": rels(("rId1", "slide", "s/x.bin")),
        },
    )


def noise() -> bytes:
    return os.urandom(400_000)  # keeps the packing ratio of the file ordinary


def test_the_libraries_really_follow_the_lists(tmp_path: Path) -> None:
    """Without this, the tests below would prove nothing: the moved parts are what is read."""
    sheet = sheet_xml([["Örnek taşınmış sayfa", "1"]])
    assert read(tmp_path, "tasi.xlsx", moved_workbook(sheet)).text == "Örnek taşınmış sayfa | 1"
    document = (
        f'<w:document xmlns:w="{W}"><w:body>{w_para("Örnek taşınmış metin.")}</w:body></w:document>'
    )
    assert read(tmp_path, "tasi.docx", moved_word(document)).text == "Örnek taşınmış metin."
    slide = (
        f'<p:sld xmlns:a="{A}" xmlns:p="{P}"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr/>'
        "</p:nvSpPr><p:txBody><a:p><a:r><a:t>Örnek taşınmış slayt</a:t></a:r></a:p></p:txBody>"
        "</p:sp></p:spTree></p:cSld></p:sld>"
    )
    assert read(tmp_path, "tasi.pptx", moved_slide(slide)).text == "Örnek taşınmış slayt"


def test_a_part_name_in_a_reason_has_no_control_signs(tmp_path: Path) -> None:
    deck = build_pptx(
        [Slide("yem")],
        parts={
            "ppt/s\x9b2J.xml": "<p:sld",
            "ppt/_rels/presentation.xml.rels": rels(("rId1", "slide", "s\x9b2J.xml")),
        },
    )
    found = read(tmp_path, "ad.pptx", deck)
    assert found.reason == "damaged: the part ppt/s2J.xml is not valid XML"


def test_every_member_is_held_to_the_part_limit_whatever_it_is_called(tmp_path: Path) -> None:
    limits = Limits(max_part_bytes=1024 * 1024)
    reason = "too large: one part of this file is 2 MB when unpacked, the limit is 1 MB"
    filler = os.urandom(1_000_000).hex()  # 2 MB that does not pack away
    strings = f'<sst xmlns="{S}"><si><t>{filler}</t></si></sst>'
    cell = '<c r="A1" t="s"><v>0</v></c>'
    sheet = f'<worksheet xmlns="{S}"><sheetData><row r="1">{cell}</row></sheetData></worksheet>'
    document = f'<w:document xmlns:w="{W}"><w:body>{w_para(filler)}</w:body></w:document>'
    for name, data in [
        ("paylasilan.xlsx", moved_workbook(sheet, strings)),
        ("ana.docx", moved_word(document)),
        ("resim.pptx", build_pptx([Slide("Örnek")], parts={"ppt/media/x.bin": filler})),
    ]:
        assert read(tmp_path, name, data, limits).reason == reason, name


def test_every_part_a_library_holds_whole_is_held_to_the_tag_limit(tmp_path: Path) -> None:
    limits = Limits(max_xml_tags=10_000)
    many = "<x/>" * 12_000
    book = (
        f'<workbook xmlns="{S}" xmlns:r="{DOC}/relationships"><sheets>'
        f'<sheet name="Örnek" sheetId="1" r:id="rId1"/></sheets><ornek>{many}</ornek></workbook>'
    )
    data = moved_workbook(sheet_xml([["Örnek"]]))
    data = build_xlsx([], parts={**parts(data), "xl/b.bin": book, "o.bin": noise()})
    found = read(tmp_path, "kitap.xlsx", data, limits)
    assert (found.reason or "").startswith("too large: one part of this file is built from 12,0")

    paragraphs = w_para("Örnek") * 3_000
    document = f'<w:document xmlns:w="{W}"><w:body>{paragraphs}</w:body></w:document>'
    found = read(tmp_path, "ana.docx", moved_word(document), limits)
    assert (found.reason or "").startswith("too large: this Word file is built from 18,0")

    lines = "<a:p><a:r><a:t>a</a:t></a:r></a:p>" * 3_000
    slide = (
        f'<p:sld xmlns:a="{A}" xmlns:p="{P}"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr/>'
        f"</p:nvSpPr><p:txBody>{lines}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>"
    )
    found = read(tmp_path, "slayt.pptx", moved_slide(slide), limits)
    assert (found.reason or "").startswith("too large: one part of this file is built from 18,0")


def test_sheets_and_shared_strings_are_read_in_pieces_so_their_tags_do_not_count(
    tmp_path: Path,
) -> None:
    """openpyxl reads them row by row and string by string. A long sheet is not a danger."""
    limits = Limits(max_xml_tags=10_000)
    rows = [[f"Örnek {n}", str(n)] for n in range(3_000)]  # about 30,000 tags
    strings = f'<sst xmlns="{S}">' + "<si><t>Örnek</t></si>" * 3_000 + "</sst>"
    found = read(tmp_path, "uzun.xlsx", moved_workbook(sheet_xml(rows), strings), limits)
    assert found.state == "parsed" and found.text.endswith("Örnek 2999 | 2999")


def test_sheets_and_shared_strings_have_a_tag_limit_of_their_own_on_all_of_them_together(
    tmp_path: Path,
) -> None:
    """openpyxl keeps every tag it does not know. 570 KB of them once took 900 MB."""
    assert Limits().max_streamed_tags == 6_000_000  # a real 48 MB sheet has about 5,000,000
    limits = Limits(max_xml_tags=10_000, max_streamed_tags=50_000)
    junk = "<ornek>" + "<a/>" * 30_000 + "</ornek>"
    cell = '<c r="A1" t="s"><v>0</v></c>'
    plain_sheet = f'<worksheet xmlns="{S}"><sheetData><row r="1">{cell}</row></sheetData>'
    sheet, strings = f"{plain_sheet}</worksheet>", f'<sst xmlns="{S}"><si><t>Örnek</t></si>'
    for name, data in [
        ("sayfa.xlsx", moved_workbook(f"{plain_sheet}{junk}</worksheet>", f"{strings}</sst>")),
        ("metin.xlsx", moved_workbook(sheet, f"{strings}{junk}</sst>")),
    ]:
        assert read(tmp_path, name, data, limits).text == "Örnek", name
    both = moved_workbook(f"{plain_sheet}{junk}</worksheet>", f"{strings}{junk}</sst>")
    found = read(tmp_path, "ikisi.xlsx", both, limits)
    reason = found.reason or ""
    assert reason.startswith("too large: the sheets of this Excel file are built from 60,0")
    assert reason.endswith(" pieces of markup, the limit is 50,000")


def test_a_picture_or_a_video_may_be_larger_than_the_part_limit_but_not_the_total(
    tmp_path: Path,
) -> None:
    """Only the gate unpacks one, in pieces. The total size limit still holds it."""
    limits = Limits(max_part_bytes=1024 * 1024)
    video = os.urandom(2_000_000)  # 2 MB that does not pack away
    deck = build_pptx([], parts={**parts(picture_on_slide("")), "ppt/media/resim.svg": video})
    word = build_docx(
        w_para("Örnek videolu metin."),
        parts={
            "word/media/video.mp4": video,
            "word/_rels/document.xml.rels": rels(
                ("rId1", "styles", "styles.xml"), ("rId7", "video", "media/video.mp4")
            ),
        },
    )
    assert read(tmp_path, "videolu.pptx", deck, limits).text == "Örnek slayt\n\nResimli"
    assert read(tmp_path, "videolu.docx", word, limits).text == "Örnek videolu metin."
    total = Limits(max_part_bytes=1024 * 1024, max_unpacked_bytes=1024 * 1024)
    found = read(tmp_path, "videolu.docx", word, total)
    assert (found.reason or "").startswith("too large: 2 MB when unpacked, the limit is 1 MB")

    # A part that is not a picture, or that is also linked as something else, keeps the limit.
    reason = "too large: one part of this file is 2 MB when unpacked, the limit is 1 MB"
    unlisted = build_docx(w_para("Örnek"), parts={"word/media/video.mp4": video})
    two_faced = build_docx(
        w_para("Örnek"),
        parts={
            "word/media/video.mp4": video,
            "word/_rels/document.xml.rels": rels(
                ("rId1", "styles", "media/video.mp4"), ("rId7", "video", "media/video.mp4")
            ),
        },
    )
    book = build_xlsx(
        [("Örnek", sheet_xml([["Örnek"]]))],
        parts={
            "xl/media/resim.png": video,
            "xl/drawings/_rels/drawing1.xml.rels": rels(("rId1", "image", "../media/resim.png")),
        },
    )
    for name, data in [("tek.docx", unlisted), ("iki.docx", two_faced), ("resim.xlsx", book)]:
        assert read(tmp_path, name, data, limits).reason == reason, name


def parts(data: bytes) -> dict[str, bytes]:
    import io
    import zipfile

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


# --- members no reader parses -------------------------------------------------------------

SVG = (
    '<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" '
    '"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY ns_svg "http://www.w3.org/2000/svg">]>'
    '<svg xmlns="&ns_svg;" width="10" height="10"><rect width="10" height="10"/></svg>'
)


def picture_on_slide(svg: str, also_as_slide: bool = False) -> bytes:
    links = [("rId1", "slide", "slides/slide1.xml")]
    if also_as_slide:
        links.append(("rId2", "slide", "media/resim.svg"))
    ids = "".join(f'<p:sldId id="{255 + n}" r:id="rId{n}"/>' for n in range(1, len(links) + 1))
    return build_pptx(
        [Slide("Örnek slayt", ("Resimli",))],
        parts={
            "ppt/media/resim.svg": svg,
            "ppt/slides/_rels/slide1.xml.rels": rels(("rId5", "image", "../media/resim.svg")),
            "ppt/_rels/presentation.xml.rels": rels(*links),
            "ppt/presentation.xml": (
                f'<p:presentation xmlns:p="{P}" xmlns:r="{DOC}/relationships">'
                f"<p:sldIdLst>{ids}</p:sldIdLst></p:presentation>"
            ),
        },
    )


def test_a_picture_with_a_dtd_does_not_refuse_the_file_no_reader_parses_it(
    tmp_path: Path,
) -> None:
    found = read(tmp_path, "resimli.pptx", picture_on_slide(SVG))
    assert found.state == "parsed" and found.text == "Örnek slayt\n\nResimli"
    word = build_docx(
        w_para("Örnek resimli metin."),
        parts={
            "word/media/resim.svg": SVG,
            "word/_rels/document.xml.rels": rels(
                ("rId1", "styles", "styles.xml"), ("rId7", "image", "media/resim.svg")
            ),
        },
    )
    assert read(tmp_path, "resimli.docx", word).text == "Örnek resimli metin."


def test_a_picture_that_a_list_also_calls_a_slide_is_checked_like_a_slide(tmp_path: Path) -> None:
    found = read(tmp_path, "iki-yuzlu.pptx", picture_on_slide(SVG, also_as_slide=True))
    assert (found.state, found.reason) == ("skipped", DTD_REASON)


def test_a_link_of_another_kind_is_never_opened_as_a_slide(tmp_path: Path) -> None:
    """The deck's list of slides points at a picture link: our reader does not follow it."""
    deck = picture_on_slide(SVG)
    deck = build_pptx(
        [],
        parts={
            **parts(deck),
            "ppt/_rels/presentation.xml.rels": rels(
                ("rId1", "slide", "slides/slide1.xml"), ("rId2", "image", "media/resim.svg")
            ),
            "ppt/presentation.xml": (
                f'<p:presentation xmlns:p="{P}" xmlns:r="{DOC}/relationships"><p:sldIdLst>'
                '<p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/>'
                "</p:sldIdLst></p:presentation>"
            ),
        },
    )
    found = read(tmp_path, "yanlis-bag.pptx", deck)
    assert found.state == "parsed" and found.pages_count == 1


def test_in_excel_a_picture_with_a_dtd_still_refuses_the_file(tmp_path: Path) -> None:
    """openpyxl looks up some links by their number alone, whatever their kind. So no exception."""
    book = build_xlsx(
        [("Örnek", sheet_xml([["Örnek"]]))],
        parts={
            "xl/media/resim.svg": SVG,
            "xl/drawings/_rels/drawing1.xml.rels": rels(("rId1", "image", "../media/resim.svg")),
        },
    )
    assert read(tmp_path, "resimli.xlsx", book).reason == DTD_REASON


# --- one sheet part under many tabs -------------------------------------------------------

SHARED_REASON = (
    "refused: this Excel file lists one sheet part under more than one tab. "
    "Excel never writes that, and each tab would be read again"
)


def one_sheet_under_four_tabs(same_id: bool) -> bytes:
    """One sheet part, four tabs. Either all four tabs name one link, or four links go to it."""
    ids = ["rId1"] * 4 if same_id else [f"rId{n}" for n in range(1, 5)]
    tabs = "".join(
        f'<sheet name="Örnek {n}" sheetId="{n}" r:id="{rid}"/>' for n, rid in enumerate(ids, 1)
    )
    book = f'<workbook xmlns="{S}" xmlns:r="{DOC}/relationships"><sheets>{tabs}</sheets></workbook>'
    links = sorted(set(ids)) if same_id else ids
    book_rels = rels(*((rid, "worksheet", "worksheets/sheet1.xml") for rid in links))
    return build_xlsx(
        [("Örnek", sheet_xml([["Örnek"]]))],
        parts={"xl/workbook.xml": book, "xl/_rels/workbook.xml.rels": book_rels},
    )


@pytest.mark.parametrize("same_id", [True, False])
def test_one_sheet_part_under_many_tabs_is_refused(tmp_path: Path, same_id: bool) -> None:
    """Each tab is parsed again: 5.9 M tags took 5.5 s under one tab and 22.7 s under four."""
    found = read(tmp_path, "dort.xlsx", one_sheet_under_four_tabs(same_id))
    assert (found.state, found.reason) == ("skipped", SHARED_REASON)


def test_one_sheet_part_under_one_tab_is_still_read(tmp_path: Path) -> None:
    found = read(tmp_path, "bir.xlsx", build_xlsx([("Örnek", sheet_xml([["Örnek"]]))]))
    assert found.state == "parsed" and found.text.endswith("Örnek")


@pytest.mark.parametrize(
    "second",
    [
        "../xl/worksheets/sheet1.xml",
        "/xl/worksheets/sheet1.xml",
        "./worksheets/sheet1.xml",
        "worksheets/sheet%31.xml",
        "Worksheets/SHEET1.xml",
    ],
)
def test_one_sheet_part_is_refused_whatever_way_its_second_link_is_written(
    tmp_path: Path, second: str
) -> None:
    tabs = (
        '<sheet name="Örnek 1" sheetId="1" r:id="rId1"/>'
        '<sheet name="Örnek 2" sheetId="2" r:id="rId2"/>'
    )
    book = f'<workbook xmlns="{S}" xmlns:r="{DOC}/relationships"><sheets>{tabs}</sheets></workbook>'
    book_rels = rels(("rId1", "worksheet", "worksheets/sheet1.xml"), ("rId2", "worksheet", second))
    data = build_xlsx(
        [("Örnek", sheet_xml([["Örnek"]]))],
        parts={"xl/workbook.xml": book, "xl/_rels/workbook.xml.rels": book_rels},
    )
    found = read(tmp_path, "yazim.xlsx", data)
    assert (found.state, found.reason) == ("skipped", SHARED_REASON), second


def test_two_tabs_in_the_strict_namespace_are_not_called_one_sheet_under_two_tabs(
    tmp_path: Path,
) -> None:
    strict = "http://purl.oclc.org/ooxml/officeDocument/relationships"
    tabs = (
        '<sheet name="Örnek 1" sheetId="1" r:id="rId1"/>'
        '<sheet name="Örnek 2" sheetId="2" r:id="rId2"/>'
    )
    book = f'<workbook xmlns="{S}" xmlns:r="{strict}"><sheets>{tabs}</sheets></workbook>'
    data = build_xlsx(
        [("A", sheet_xml([["Örnek"]])), ("B", sheet_xml([["Örnek"]]))],
        parts={"xl/workbook.xml": book},
    )
    assert read(tmp_path, "siki.xlsx", data).reason != SHARED_REASON
