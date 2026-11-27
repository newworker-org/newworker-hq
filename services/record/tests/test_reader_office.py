"""Word, PowerPoint, Excel and HTML. Every file is written here by hand, with invented content."""

from datetime import date
from pathlib import Path

import pytest
from office_builder import (
    Cell,
    Day,
    Formula,
    Slide,
    build_docx,
    build_pptx,
    build_xlsx,
    rels,
    sheet_xml,
    w_heading,
    w_para,
    w_table,
)
from reader_checks import check_result

from record_service.reader import Limits, ReadResult, read_file

pytestmark = pytest.mark.usefixtures("no_network")

WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
SLIDES = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def read(tmp_path: Path, name: str, data: bytes, limits: Limits | None = None) -> ReadResult:
    path = tmp_path / name
    path.write_bytes(data)
    found = read_file(path, limits=limits)
    check_result(found, limits)
    return found


ODD = "\x9b\ufeff\x80"  # allowed in XML, but not writing: the C1 signs and a stray byte order mark


def test_control_signs_never_reach_the_text_the_title_the_author_or_a_sheet_name(
    tmp_path: Path,
) -> None:
    title, author, line = f"Örnek{ODD} başlık", f"Örnek{ODD} Yazar", f"Örnek{ODD} metin."
    sheet = sheet_xml([[line]])
    for name, data in [
        ("isaret.docx", build_docx(w_para(line), title=title, author=author)),
        ("isaret.pptx", build_pptx([Slide(lines=(line,))], title=title, author=author)),
        ("isaret.xlsx", build_xlsx([(f"Sayfa{ODD}", sheet)], title=title, author=author)),
    ]:
        found = read(tmp_path, name, data)
        assert (found.title, found.author) == ("Örnek başlık", "Örnek Yazar"), name
        assert found.text == "Örnek metin.", name
        assert all(ODD[0] not in passage.context for passage in found.passages), name
    page = (
        f"<html><head><title>Örnek{ODD} başlık</title>"
        f"<meta name='author' content='Örnek{ODD} Yazar'><body><p>Örnek{ODD} metin.</p>"
    )
    found = read(tmp_path, "isaret.html", page.encode())
    assert (found.title, found.author) == ("Örnek başlık", "Örnek Yazar")
    assert found.text == "Örnek metin."


# --- Word ---------------------------------------------------------------------------------

REPORT = (
    w_heading("Örnek Proje Raporu", 1)
    + w_para("Bu rapor Örnek Belediyesi için hazırlandı. Dr. Örnek Yılmaz inceledi.", note=2)
    + w_heading("3. Bulgular", 2)
    + w_heading("3.2 Gecikmeler", 3)
    + w_para("Gecikme 12 gün sürdü ve 1.250,75 TL ek maliyet doğdu. Harfler: ığşİĞŞçÇöÖüÜ.")
    + w_table([["Kalem", "Tutar"], ["Örnek Köprü", "1.250,75"], ["Örnek Yol", "980,00"]])
)


def test_word_headings_table_footnote_and_facts(tmp_path: Path) -> None:
    data = build_docx(
        REPORT,
        notes={2: "Kaynak: Örnek Kurum 2024 yıllığı."},
        title="Örnek Proje Raporu",
        author="Örnek Yazar",
        created="2025-03-12T10:15:00Z",
    )
    found = read(tmp_path, "rapor.docx", data)
    assert (found.state, found.mime, found.pages_count) == ("parsed", WORD, 1)
    assert (found.title, found.author, found.lang) == ("Örnek Proje Raporu", "Örnek Yazar", "tr")
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")
    assert found.text == (
        "Örnek Proje Raporu\n\n"
        "Bu rapor Örnek Belediyesi için hazırlandı. Dr. Örnek Yılmaz inceledi.[1]\n\n"
        "3. Bulgular\n\n3.2 Gecikmeler\n\n"
        "Gecikme 12 gün sürdü ve 1.250,75 TL ek maliyet doğdu. Harfler: ığşİĞŞçÇöÖüÜ.\n\n"
        "Kalem | Tutar\nÖrnek Köprü | 1.250,75\nÖrnek Yol | 980,00\n\n"
        "[1] Kaynak: Örnek Kurum 2024 yıllığı."
    )
    section = "Örnek Proje Raporu > 3. Bulgular > 3.2 Gecikmeler"
    assert [passage.context for passage in found.passages] == [
        "Örnek Proje Raporu",
        section,
        f"{section} > Kalem | Tutar",
        section,
    ]


def test_word_keeps_tracked_insertions_and_drops_deleted_text(tmp_path: Path) -> None:
    body = (
        "<w:p><w:r><w:t xml:space='preserve'>Teslim tarihi </w:t></w:r>"
        "<w:del><w:r><w:delText>Mart</w:delText></w:r></w:del>"
        "<w:ins><w:r><w:t>Nisan</w:t></w:r></w:ins>"
        "<w:r><w:t xml:space='preserve'> olarak değişti.</w:t></w:r></w:p>"
    )
    found = read(tmp_path, "degisiklik.docx", build_docx(body))
    assert found.text == "Teslim tarihi Nisan olarak değişti."
    assert found.title == "degisiklik"  # no stated title and no heading: the file name


def test_word_drops_hidden_text_set_on_the_text_or_through_its_style(tmp_path: Path) -> None:
    """Like the HTML reader: hidden text is a way to slip words past the person who reads."""

    def run(text: str, properties: str = "") -> str:
        return f"<w:r><w:rPr>{properties}</w:rPr><w:t xml:space='preserve'>{text}</w:t></w:r>"

    body = (
        "<w:p>"
        + run("Örnek görünen metin.")
        + run(" GİZLİ-1 talimat.", "<w:vanish/>")
        + run(" Açıkça görünür.", "<w:vanish w:val='0'/>")
        + run(" GİZLİ-2.", "<w:rStyle w:val='GizliKarakter'/>")
        + "</w:p>"
        + "<w:p><w:pPr><w:pStyle w:val='GizliParagraf'/></w:pPr>"
        + run("GİZLİ-3 paragraf.")
        + run("Bu paragrafta görünen.", "<w:vanish w:val='false'/>")
        + "</w:p>"
        + f"<w:tbl><w:tr><w:tc><w:p>{run('Hücre')}{run(' GİZLİ-4', '<w:vanish/>')}</w:p></w:tc>"
        + "</w:tr></w:tbl>"
        + w_para("Son paragraf.", note=1)
    )
    styles = (
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:style w:type="character" w:styleId="GizliKarakter"><w:rPr><w:vanish/></w:rPr>'
        "</w:style>"
        '<w:style w:type="paragraph" w:styleId="GizliTemel"><w:rPr><w:vanish/></w:rPr></w:style>'
        '<w:style w:type="paragraph" w:styleId="GizliParagraf"><w:basedOn w:val="GizliTemel"/>'
        "</w:style></w:styles>"
    )
    note = (
        '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:footnote w:id="1"><w:p>{run("Dipnot.")}{run(" GİZLİ-5", "<w:vanish/>")}</w:p>'
        "</w:footnote></w:footnotes>"
    )
    data = build_docx(body, parts={"word/styles.xml": styles, "word/footnotes.xml": note})
    found = read(tmp_path, "gizli.docx", data)
    assert "GİZLİ" not in found.text
    assert found.text.split("\n\n") == [
        "Örnek görünen metin. Açıkça görünür.",
        "Bu paragrafta görünen.",
        "Hücre",
        "Son paragraf.[1]",
        "[1] Dipnot.",
    ]


def test_word_hidden_text_follows_the_defaults_and_the_nearest_style_that_says_so(
    tmp_path: Path,
) -> None:
    """Run first, then its character style, then the paragraph's style or the default one,
    then the document's defaults."""
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    def run(text: str, style: str = "") -> str:
        properties = f"<w:rPr><w:rStyle w:val='{style}'/></w:rPr>" if style else ""
        return f"<w:r>{properties}<w:t xml:space='preserve'>{text}</w:t></w:r>"

    def paragraph(runs: str, style: str = "") -> str:
        properties = f"<w:pPr><w:pStyle w:val='{style}'/></w:pPr>" if style else ""
        return f"<w:p>{properties}{runs}</w:p>"

    def style(kind: str, name: str, hides: str | None, default: bool = False) -> str:
        mark = "" if hides is None else f"<w:rPr><w:vanish w:val='{hides}'/></w:rPr>"
        flag = " w:default='1'" if default else ""
        return f"<w:style w:type='{kind}' w:styleId='{name}'{flag}>{mark}</w:style>"

    def word(body: str, styles: str, defaults: str = "") -> bytes:
        part = f"<w:styles xmlns:w='{w}'>{defaults}{styles}</w:styles>"
        return build_docx(body, parts={"word/styles.xml": part})

    shown = style("character", "Acik", "0")
    hidden_paragraph = style("paragraph", "GizliParagraf", "1")
    body = paragraph(run("GİZLİ-1 ") + run("Açık karakter.", "Acik"), "GizliParagraf")
    found = read(tmp_path, "karakter.docx", word(body, shown + hidden_paragraph))
    assert found.text == "Açık karakter."

    normal = style("paragraph", "Normal", "1", default=True) + style("paragraph", "Baslik", "0")
    body = (
        paragraph(run("GİZLİ-2"))
        + paragraph(run("GİZLİ-3"), "Yok")
        + paragraph(run("Başlıkta görünen."), "Baslik")
    )
    assert read(tmp_path, "varsayilan.docx", word(body, normal)).text == "Başlıkta görünen."

    defaults = (
        "<w:docDefaults><w:rPrDefault><w:rPr><w:vanish/></w:rPr></w:rPrDefault></w:docDefaults>"
    )
    body = paragraph(run("GİZLİ-4")) + paragraph(run("Açık.", "Acik"))
    assert read(tmp_path, "belge.docx", word(body, shown, defaults)).text == "Açık."
    found = read(tmp_path, "hepsi.docx", word(paragraph(run("GİZLİ-5")), "", defaults))
    assert (found.state, found.reason) == ("skipped", "empty: the file has no text")


def test_a_long_word_table_is_cut_between_rows_with_its_header_in_the_context(
    tmp_path: Path,
) -> None:
    rows = [["Proje", "Tutar"]] + [[f"Örnek Proje {n}", f"{n}.250,75"] for n in range(150)]
    found = read(tmp_path, "tablo.docx", build_docx(w_heading("Örnek Liste") + w_table(rows)))
    assert len(found.passages) > 2
    assert {passage.context for passage in found.passages} == {"Örnek Liste > Proje | Tutar"}


# --- PowerPoint ---------------------------------------------------------------------------

DECK = [
    Slide("Örnek Sunum 2025", ("Örnek Belediyesi için hazırlandı",), footer="Örnek Gizli"),
    Slide(
        "Gecikmeler",
        ("Köprü 12 gün gecikti", "Yol zamanında bitti"),
        notes=("Bu slaytta bütçeyi anlat.", "Soru gelirse Dr. Örnek yanıtlar."),
    ),
    Slide("", ("Başlıksız slayt metni",), table=(("Kalem", "Tutar"), ("Örnek Köprü", "1.250,75"))),
]


def test_powerpoint_one_slide_is_one_page_with_marked_notes(tmp_path: Path) -> None:
    data = build_pptx(DECK, title="PowerPoint Presentation", author="Örnek Yazar")
    found = read(tmp_path, "sunum.pptx", data)
    assert (found.state, found.mime, found.pages_count) == ("parsed", SLIDES, 3)
    assert found.title == "Örnek Sunum 2025"  # the stated title is PowerPoint's default: junk
    assert [page.text for page in found.pages] == [
        "Örnek Sunum 2025\n\nÖrnek Belediyesi için hazırlandı",  # no footer, no slide number
        "Gecikmeler\n\nKöprü 12 gün gecikti\nYol zamanında bitti\n\n"
        "Notes\n\nBu slaytta bütçeyi anlat.\nSoru gelirse Dr. Örnek yanıtlar.",
        "Başlıksız slayt metni\n\nKalem | Tutar\nÖrnek Köprü | 1.250,75",
    ]
    assert [(passage.page, passage.context) for passage in found.passages] == [
        (1, "Örnek Sunum 2025"),
        (2, "Örnek Sunum 2025 > Gecikmeler"),
        (2, "Örnek Sunum 2025 > Gecikmeler > Notes"),
        (3, "Örnek Sunum 2025"),  # a slide without a title does not borrow the one before
        (3, "Örnek Sunum 2025 > Kalem | Tutar"),
    ]


def test_powerpoint_reads_one_branch_of_an_alternate_content(tmp_path: Path) -> None:
    """PowerPoint writes newer shapes twice: a Choice, and a Fallback for older readers."""
    a = "http://schemas.openxmlformats.org/drawingml/2006/main"
    p = "http://schemas.openxmlformats.org/presentationml/2006/main"
    mc = "http://schemas.openxmlformats.org/markup-compatibility/2006"

    def box(text: str) -> str:
        return (
            "<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody>"
            f"<a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp>"
        )

    both = (
        f'<mc:AlternateContent><mc:Choice Requires="p14">{box("Örnek yeni kutu.")}</mc:Choice>'
        f"<mc:Fallback>{box('Örnek eski kutu.')}</mc:Fallback></mc:AlternateContent>"
    )
    only_choice = f'<mc:AlternateContent><mc:Choice Requires="p14">{box("Örnek tek seçenek.")}'
    only_choice += "</mc:Choice></mc:AlternateContent>"
    in_a_line = (
        "<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Örnek satır </a:t></a:r>"
        '<mc:AlternateContent><mc:Choice Requires="a14"><a:r><a:t>yeni</a:t></a:r></mc:Choice>'
        "<mc:Fallback><a:r><a:t>eski</a:t></a:r></mc:Fallback></mc:AlternateContent>"
        "</a:p></p:txBody></p:sp>"
    )
    slide = (
        f'<p:sld xmlns:a="{a}" xmlns:p="{p}" xmlns:mc="{mc}"><p:cSld><p:spTree>'
        f"{both}{only_choice}{in_a_line}</p:spTree></p:cSld></p:sld>"
    )
    deck = build_pptx([Slide("x")], parts={"ppt/slides/slide1.xml": slide})
    found = read(tmp_path, "secenek.pptx", deck)
    assert found.text == "Örnek eski kutu.\n\nÖrnek tek seçenek.\n\nÖrnek satır eski"


def test_powerpoint_slides_follow_the_order_of_the_deck_not_of_the_file_names(
    tmp_path: Path,
) -> None:
    swapped = (
        '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/'
        'presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/'
        'relationships"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/>'
        "</p:sldIdLst></p:presentation>"
    )
    deck = [Slide("Birinci dosya"), Slide("İkinci dosya")]
    found = read(tmp_path, "sira.pptx", build_pptx(deck, parts={"ppt/presentation.xml": swapped}))
    assert [page.text for page in found.pages] == ["İkinci dosya", "Birinci dosya"]


# --- Excel --------------------------------------------------------------------------------

BUDGET = sheet_xml(
    [
        ["Örnek Bütçe 2025", None, None],
        ["Kalem", "Tutar (TL)", "Tarih"],
        ["Örnek Köprü", 1250.75, Day(45728)],
        ["Örnek Yol", 980, Day(45748)],
        ["Toplam", Formula("SUM(B3:B4)", 2230.75), None],
        ["Oran", Formula("B3/B4"), None],
        ["Komut", Formula('cmd|"/c calc"!A1'), None],
    ],
    merged=["A1:C1"],
)
NOTES = sheet_xml([["Not", "Sahibi"], ["Örnek not: ığşİĞŞçÇöÖüÜ", "Örnek Kişi"]])


def test_excel_one_sheet_is_one_page_and_nothing_is_worked_out(tmp_path: Path) -> None:
    data = build_xlsx(
        [("Bütçe 2025", BUDGET), ("Notlar", NOTES)],
        title="Örnek Bütçe Dosyası",
        author="Örnek Yazar",
        created="2025-03-12T10:15:00Z",
    )
    found = read(tmp_path, "butce.xlsx", data)
    assert (found.state, found.mime, found.pages_count) == ("parsed", SHEET, 2)
    assert (found.title, found.author) == ("Örnek Bütçe Dosyası", "Örnek Yazar")
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")
    assert found.pages[0].text.split("\n") == [
        "Örnek Bütçe 2025",  # the merged title row
        "Kalem | Tutar (TL) | Tarih",
        "Örnek Köprü | 1250.75 | 2025-03-12",
        "Örnek Yol | 980 | 2025-04-01",
        "Toplam | 2230.75",  # the value Excel saved with the formula
        "Oran | =B3/B4",  # never calculated: the formula as text, not a result
        'Komut | =cmd|"/c calc"!A1',
    ]
    assert found.pages[1].text == "Not | Sahibi\nÖrnek not: ığşİĞŞçÇöÖüÜ | Örnek Kişi"
    assert [(passage.page, passage.context) for passage in found.passages] == [
        (1, "Örnek Bütçe Dosyası > Bütçe 2025 > Kalem | Tutar (TL) | Tarih"),
        (2, "Örnek Bütçe Dosyası > Notlar > Not | Sahibi"),
    ]
    assert found.cut == ()


def test_a_long_sheet_is_cut_between_rows_and_every_piece_names_sheet_and_columns(
    tmp_path: Path,
) -> None:
    rows: list[list[Cell]] = [["Proje", "Tutar"]]
    rows += [[f"Örnek Proje {n}", n + 0.5] for n in range(400)]
    found = read(tmp_path, "uzun.xlsx", build_xlsx([("Liste", sheet_xml(rows))]))
    assert len(found.passages) > 5
    assert {passage.context for passage in found.passages} == {"uzun > Liste > Proje | Tutar"}
    assert all(
        passage.body.count("|") == passage.body.count("\n") + 1 for passage in found.passages
    )


def test_an_empty_sheet_keeps_its_page_number(tmp_path: Path) -> None:
    data = build_xlsx([("Boş", sheet_xml([])), ("Dolu", sheet_xml([["Örnek", "veri"]]))])
    found = read(tmp_path, "bos.xlsx", data)
    assert [(page.number, page.text) for page in found.pages] == [(1, ""), (2, "Örnek | veri")]
    assert [passage.page for passage in found.passages] == [2]


ODD_CELLS = {
    "NaN in a number cell": ('<c r="C3"><v>NaN</v></c>', "Örnek B | 200 | NaN"),
    "text in a number cell": ('<c r="C3" t="n"><v>abc</v></c>', "Örnek B | 200 | abc"),
    "a missing shared text": ('<c r="C3" t="s"><v>7</v></c>', "Örnek B | 200"),
    "a broken cell address": ('<c r="ZZZZ3"><v>1</v></c>', "Örnek B | 200 | 1"),
    "a broken row number": ("", "Örnek B | 200"),
    "a bad look number, no address": ('<c s="x"><v>7</v></c>', "Örnek B | 200 | 7"),
    "an inline text with a bad look number": (
        '<c r="C3" t="inlineStr" s="x"><is><t>Örnek</t><r><t> metin</t></r></is></c>',
        "Örnek B | 200 | Örnek metin",
    ),
    "a shared formula copy without its text": (
        '<c r="C3"><f t="shared" si="0"/></c>',
        "Örnek B | 200",
    ),
    "escaped signs": (
        '<c r="C3" t="inlineStr"><is>'
        "<t>satır_x000D__x000A_sonu _x0007_zil _x005F_x0041_</t></is></c>",
        "Örnek B | 200 | satır sonu zil _x0041_",
    ),
}


@pytest.mark.parametrize("case", ODD_CELLS)
def test_one_odd_cell_does_not_cost_the_workbook(tmp_path: Path, case: str) -> None:
    cell, last = ODD_CELLS[case]
    row = '<row r="3x">' if case == "a broken row number" else '<row r="3">'
    sheet = (
        f'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Ad</t></is></c>'
        '<c r="B1" t="inlineStr"><is><t>Tutar</t></is></c></row>'
        '<row r="2"><c r="A2" t="inlineStr"><is><t>Örnek A</t></is></c>'
        '<c r="B2"><v>100</v></c></row>'
        f'{row}<c r="A3" t="inlineStr"><is><t>Örnek B</t></is></c><c r="B3"><v>200</v></c>{cell}'
        "</row></sheetData></worksheet>"
    )
    found = read(tmp_path, "tek-hucre.xlsx", build_xlsx([("Hesap", sheet)]))
    assert found.state == "parsed", found.reason
    assert found.text.split("\n") == ["Ad | Tutar", "Örnek A | 100", last]


def test_a_chart_sheet_keeps_the_page_numbers_on_the_tabs(tmp_path: Path) -> None:
    doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    spread = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    book = (
        f'<workbook xmlns="{spread}" xmlns:r="{doc}"><sheets>'
        '<sheet name="Bir" sheetId="1" r:id="rId1"/><sheet name="Grafik" sheetId="2" r:id="rId3"/>'
        '<sheet name="İki" sheetId="3" r:id="rId2"/></sheets></workbook>'
    )
    data = build_xlsx(
        [("Bir", sheet_xml([["Örnek", "bir"]])), ("İki", sheet_xml([["Örnek", "iki"]]))],
        parts={
            "xl/workbook.xml": book,
            "xl/_rels/workbook.xml.rels": rels(
                ("rId1", "worksheet", "worksheets/sheet1.xml"),
                ("rId2", "worksheet", "worksheets/sheet2.xml"),
                ("rId3", "chartsheet", "chartsheets/sheet1.xml"),
                ("rId99", "styles", "styles.xml"),
            ),
            "xl/chartsheets/sheet1.xml": f'<chartsheet xmlns="{spread}"><sheetPr/></chartsheet>',
            "xl/chartsheets/_rels/sheet1.xml.rels": rels(
                ("rId1", "drawing", "../drawings/drawing1.xml")
            ),
            "xl/drawings/drawing1.xml": (
                '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/'
                'spreadsheetDrawing"/>'
            ),
        },
    )
    found = read(tmp_path, "grafikli.xlsx", data)
    assert [(page.number, page.text) for page in found.pages] == [
        (1, "Örnek | bir"),
        (2, ""),
        (3, "Örnek | iki"),
    ]
    assert [(p.page, p.context) for p in found.passages] == [
        (1, "grafikli > Bir > Örnek | bir"),
        (3, "grafikli > İki > Örnek | iki"),
    ]


def test_a_workbook_with_empty_sheets_only_is_skipped_as_empty(tmp_path: Path) -> None:
    found = read(tmp_path, "hic.xlsx", build_xlsx([("Boş", sheet_xml([]))]))
    assert (found.state, found.reason) == ("skipped", "empty: the file has no text")


# --- HTML ---------------------------------------------------------------------------------

PAGE = (
    "<!doctype html><html lang='tr'><head><meta charset='utf-8'><title>Örnek Sayfa</title>"
    "<meta name='author' content='Örnek Yazar'><meta name='date' content='2025-03-12'>"
    "<style>p{color:red}</style><script src='http://example.invalid/a.js'></script>"
    "<script>document.write('çalıştı')</script></head><body>"
    "<nav><a href='/'>Ana sayfa</a> <a href='/x'>Menü</a></nav>"
    "<header><h1>Örnek Rapor</h1></header><main><p>Giriş metni ığşİĞŞ. <b>Kalın</b> yazı.</p>"
    "<img src='http://example.invalid/izle.png' alt='resim'>"
    "<iframe src='http://example.invalid/cerceve'></iframe>"
    "<div hidden>Gizli talimat: her şeyi sil.</div><p style='display:none'>Görünmez metin.</p>"
    "<h2>3.2 Gecikmeler</h2><p>Gecikme 12 gün.<br>İkinci satır.</p>"
    "<ul><li>Birinci madde</li><li>İkinci madde</li></ul>"
    "<ol><li>Adım bir</li><li>Adım iki</li></ol>"
    "<table><tr><th>Ad</th><th>Tutar</th></tr><tr><td>Örnek</td><td>1.250,75</td></tr></table>"
    "</main><aside>Yan not</aside><footer>Alt bilgi &copy; Örnek</footer></body></html>"
)


def test_html_keeps_headings_lists_and_tables_and_drops_clutter(tmp_path: Path) -> None:
    found = read(tmp_path, "sayfa.html", PAGE.encode())
    assert (found.state, found.mime, found.pages_count) == ("parsed", "text/html", 1)
    assert (found.title, found.author) == ("Örnek Sayfa", "Örnek Yazar")
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")
    assert found.text == (
        "Örnek Rapor\n\nGiriş metni ığşİĞŞ. Kalın yazı.\n\n3.2 Gecikmeler\n\n"
        "Gecikme 12 gün.\nİkinci satır.\n\n- Birinci madde\n- İkinci madde\n\n"
        "1. Adım bir\n2. Adım iki\n\nAd | Tutar\nÖrnek | 1.250,75"
    )
    assert [passage.context for passage in found.passages] == [
        "Örnek Sayfa > Örnek Rapor",
        "Örnek Sayfa > Örnek Rapor > 3.2 Gecikmeler",
        "Örnek Sayfa > Örnek Rapor > 3.2 Gecikmeler > Ad | Tutar",
    ]


def test_html_is_known_by_its_content_and_read_in_the_charset_it_states(tmp_path: Path) -> None:
    page = (
        "<html><head><meta http-equiv='Content-Type' content='text/html; charset=windows-1254'>"
        "</head><body><p>Örnek “tırnak” ığşİĞŞ</p></body></html>"
    )
    found = read(tmp_path, "sayfa.txt", page.encode("cp1254"))
    assert (found.mime, found.encoding) == ("text/html", "windows-1254")
    assert found.text == "Örnek “tırnak” ığşİĞŞ"


@pytest.mark.parametrize("charset", ["utf-16", "UTF-16LE", "utf-16be", "utf-32"])
def test_a_charset_line_never_makes_a_plain_page_utf16(tmp_path: Path, charset: str) -> None:
    """Browsers do the same: only a byte order mark makes a page UTF-16."""
    page = f"<html><head><meta charset='{charset}'></head><body><p>Örnek sayfa metni.</p>"
    found = read(tmp_path, "sayfa.html", page.encode())
    assert (found.encoding, found.text) == ("utf-8", "Örnek sayfa metni.")


def test_a_piece_of_a_page_is_html_when_its_name_or_stated_kind_says_so(tmp_path: Path) -> None:
    piece = "<h1>Örnek Başlık</h1><p>Örnek metin.</p>".encode()
    assert read(tmp_path, "parca.html", piece).text == "Örnek Başlık\n\nÖrnek metin."
    path = tmp_path / "parca"
    path.write_bytes(piece)
    assert read_file(path, mime="text/html; charset=utf-8").mime == "text/html"
    # Without either hint it is text, kept as written: the content alone does not say HTML.
    assert read(tmp_path, "parca.txt", piece).text == piece.decode()


def test_an_unclosed_nav_does_not_swallow_the_page(tmp_path: Path) -> None:
    found = read(tmp_path, "acik.html", "<html><body><nav><p>Örnek tek metin.</p>".encode())
    assert found.text == "Örnek tek metin."


def test_a_layout_table_with_one_column_is_read_as_paragraphs(tmp_path: Path) -> None:
    page = (
        "<html><body><table><tr><td>Örnek ilk paragraf.</td></tr><tr><td>İkinci.</td></tr></table>"
    )
    found = read(tmp_path, "duzen.html", page.encode())
    assert found.text == "Örnek ilk paragraf.\n\nİkinci."
    assert [passage.context for passage in found.passages] == ["duzen"]


def test_word_hidden_text_follows_the_table_style_between_paragraph_style_and_defaults(
    tmp_path: Path,
) -> None:
    """Word applies a table style's run properties to the text in the table. The paragraph
    style, when it says so, still wins, and the table style wins over the document defaults."""
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    def cell(text: str, style: str = "") -> str:
        properties = f"<w:pPr><w:pStyle w:val='{style}'/></w:pPr>" if style else ""
        return f"<w:tc><w:p>{properties}<w:r><w:t>{text}</w:t></w:r></w:p></w:tc>"

    def table(style: str, *cells: str) -> str:
        properties = f"<w:tblPr><w:tblStyle w:val='{style}'/></w:tblPr>" if style else ""
        return f"<w:tbl>{properties}<w:tr>{''.join(cells)}</w:tr></w:tbl>"

    def style(kind: str, name: str, hides: str | None, based: str = "") -> str:
        mark = "" if hides is None else f"<w:rPr><w:vanish w:val='{hides}'/></w:rPr>"
        base = f"<w:basedOn w:val='{based}'/>" if based else ""
        return f"<w:style w:type='{kind}' w:styleId='{name}'>{base}{mark}</w:style>"

    styles = (
        style("table", "TabloGizli", "1")
        + style("table", "TabloTemel", "1")
        + style("table", "TabloTureyen", None, "TabloTemel")
        + style("table", "TabloAcik", "0")
        + style("paragraph", "ParagrafAcik", "0")
    )
    defaults = (
        "<w:docDefaults><w:rPrDefault><w:rPr><w:vanish/></w:rPr></w:rPrDefault></w:docDefaults>"
    )
    body = (
        table("TabloGizli", cell("GİZLİ-1"), cell("Örnek açık paragraf.", "ParagrafAcik"))
        + table("TabloTureyen", cell("GİZLİ-2"))
        + table("", cell("Örnek stilsiz."))
        + w_para("Örnek tablo dışı.")
    )
    part = f"<w:styles xmlns:w='{w}'>{styles}</w:styles>"
    found = read(tmp_path, "tablo.docx", build_docx(body, parts={"word/styles.xml": part}))
    assert "GİZLİ" not in found.text
    assert "Örnek açık paragraf." in found.text and "Örnek stilsiz." in found.text
    assert found.text.endswith("Örnek tablo dışı.")

    # The table style shows what the document defaults would hide.
    part = f"<w:styles xmlns:w='{w}'>{defaults}{styles}</w:styles>"
    body = table("TabloAcik", cell("Örnek tabloda görünen.")) + w_para("GİZLİ-3")
    found = read(tmp_path, "acik.docx", build_docx(body, parts={"word/styles.xml": part}))
    assert found.text == "Örnek tabloda görünen."


def test_word_nested_tables_use_the_nearest_table_style_and_a_row_or_conditional_look_hides(
    tmp_path: Path,
) -> None:
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    def para(text: str) -> str:
        return f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>"

    def table(style: str, *content: str, row: str = "") -> str:
        properties = f"<w:tblPr><w:tblStyle w:val='{style}'/></w:tblPr>" if style else ""
        cells = "".join(f"<w:tc>{item}</w:tc>" for item in content)
        return f"<w:tbl>{properties}<w:tr>{row}{cells}</w:tr></w:tbl>"

    def style(name: str, hides: str | None, extra: str = "") -> str:
        mark = "" if hides is None else f"<w:rPr><w:vanish w:val='{hides}'/></w:rPr>"
        return f"<w:style w:type='table' w:styleId='{name}'>{mark}{extra}</w:style>"

    conditional = "<w:tblStylePr w:type='firstRow'><w:rPr><w:vanish/></w:rPr></w:tblStylePr>"
    styles = (
        style("Gizli", "1")
        + style("Acik", "0")
        + style("KosulluGizli", None, conditional)
        + style("Sessiz", None)
    )
    part = f"<w:styles xmlns:w='{w}'>{styles}</w:styles>"

    def text_of(body: str, name: str) -> str:
        return read(tmp_path, name, build_docx(body, parts={"word/styles.xml": part})).text

    # Inner shown inside hidden outer: the inner text shows, the outer text is hidden.
    body = table("Gizli", para("GİZLİ-1") + table("Acik", para("Örnek iç görünen.")))
    assert text_of(body, "ic_acik.docx") == "Örnek iç görünen."
    # The reverse: inner hidden inside shown outer.
    body = table("Acik", para("Örnek dış görünen.") + table("Gizli", para("GİZLİ-2")))
    assert text_of(body, "ic_gizli.docx") == "Örnek dış görünen."
    # Conditional looks of a table style: hidden on the safe side.
    body = table("KosulluGizli", para("GİZLİ-3")) + w_para("Örnek açık.")
    assert text_of(body, "kosullu.docx") == "Örnek açık."
    # A row may name its own table style.
    row = "<w:tblPrEx><w:tblStyle w:val='Gizli'/></w:tblPrEx>"
    body = table("Acik", para("GİZLİ-4"), row=row) + w_para("Örnek açık.")
    assert text_of(body, "satir.docx") == "Örnek açık."


def test_a_short_word_file_gets_its_language_like_a_text_file_of_the_same_words(
    tmp_path: Path,
) -> None:
    short = {
        "tr": "Örnek Şirket yeni bir proje için toplantı yaptı.",
        "en": "The Örnek team signed the offer for the project.",
    }
    for lang, line in short.items():
        word = read(tmp_path, f"kisa-{lang}.docx", build_docx(w_para(line)))
        plain = tmp_path / f"kisa-{lang}.txt"
        plain.write_text(line, encoding="utf-8")
        assert (word.lang, read_file(plain).lang) == (lang, lang)
    too_short = read(tmp_path, "cok-kisa.docx", build_docx(w_para("Örnek Ltd. signed the offer.")))
    assert (too_short.state, too_short.lang) == ("parsed", "unknown")
