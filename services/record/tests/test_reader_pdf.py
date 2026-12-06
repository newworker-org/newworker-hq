"""PDF files, written by hand in pdf_builder.py so the page numbers are known for sure."""

import io
import re
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from pdf_builder import Item, Line, Picture, build_chrome_pdf, build_pdf
from pypdf import PdfReader, PdfWriter
from pypdf.errors import DependencyError
from reader_checks import check_result

from record_service.reader import ReadResult, count_pages, read_file

pytestmark = pytest.mark.usefixtures("no_network")

BODY_1 = (
    "Bu rapor Örnek Yapı A.Ş. için hazırlandı. Dr. Örnek Yılmaz ığşİĞŞçÇöÖüÜ harflerini denedi."
)
BODY_2 = "İkinci satır devam ediyor ve 1.250,75 TL tutarı 12.03.2025 tarihinde ödendi."
REPORT: list[list[Item]] = [
    [
        Line("Örnek Rapor 2024", size=20),
        Line("1. Giriş", size=15),
        Line(BODY_1),
        Line(BODY_2),
    ],
    [
        Line("2. Bütçe", size=15),
        Line("Kalemler aşağıdadır."),
        Line(cells=((72, "Proje"), (250, "Tutar"), (400, "Tarih"))),
        Line(cells=((72, "Örnek Köprü"), (250, "1.250,75"), (400, "12.03.2025"))),
        Line(cells=((72, "Örnek Yol"), (250, "980,00"), (400, "01.04.2025"))),
    ],
    [
        Line("3. Bulgular", size=15),
        Line("3.2 Gecikmeler", bold=True),
        Line("Gecikmeler yılın 3. çeyreğinde azaldı. Ayrıntı için bkz. Tablo 2."),
    ],
]


def read(tmp_path: Path, data: bytes, name: str = "rapor.pdf") -> ReadResult:
    path = tmp_path / name
    path.write_bytes(data)
    found = read_file(path)
    check_result(found)
    return found


def test_three_pages_keep_their_numbers_headings_and_facts(tmp_path: Path) -> None:
    data = build_pdf(
        REPORT, title="Örnek Rapor 2024", author="Örnek Yazar", created="D:20250312101500+03'00'"
    )
    found = read(tmp_path, data)
    assert found.state == "parsed" and found.mime == "application/pdf"
    assert found.pages_count == 3 and [page.number for page in found.pages] == [1, 2, 3]
    assert found.pages[0].text == f"Örnek Rapor 2024\n\n1. Giriş\n\n{BODY_1}\n{BODY_2}"
    assert found.pages[1].text.startswith("2. Bütçe\n\nKalemler aşağıdadır.\nProje Tutar Tarih\n")
    assert (found.title, found.author, found.lang) == ("Örnek Rapor 2024", "Örnek Yazar", "tr")
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")
    assert [(p.page, p.context) for p in found.passages] == [
        (1, "Örnek Rapor 2024 > 1. Giriş"),
        (2, "Örnek Rapor 2024 > 2. Bütçe"),
        (3, "Örnek Rapor 2024 > 3. Bulgular > 3.2 Gecikmeler"),
    ]
    # A table row in a PDF stays on its own line. It is not found as a table (see pdf.py).
    assert "Örnek Köprü 1.250,75 12.03.2025\nÖrnek Yol 980,00 01.04.2025" in found.passages[1].body
    assert found.passages[2].body.endswith("Ayrıntı için bkz. Tablo 2.")


def test_a_passage_never_crosses_a_page(tmp_path: Path) -> None:
    line = "Örnek cümle sayfa sonunda bitmiyor ve bir sonraki sayfada devam"
    found = read(tmp_path, build_pdf([[Line(line)], [Line("ediyor. Yeni cümle.")]]))
    assert [(p.page, p.body) for p in found.passages] == [(1, line), (2, "ediyor. Yeni cümle.")]


def test_every_passage_says_where_it_stands_on_its_page(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf(REPORT))
    starts = {page.number: page.start_char for page in found.pages}
    assert len(found.passages) == 3
    for passage in found.passages:
        # The page it starts on, and its place in that page's text, in characters.
        assert passage.page_char == passage.start_char - starts[passage.page or 0]
        assert (
            found.pages[(passage.page or 1) - 1]
            .text[passage.page_char or 0 :]
            .startswith(passage.body)
        )
        assert passage.page_last is None  # a passage never crosses a page (see above)
    assert [p.page for p in found.passages] == [1, 2, 3]


def test_a_passage_that_runs_onto_the_next_page_names_its_last_page() -> None:
    from record_service.reader.passages import stand
    from record_service.reader.result import Page, Passage

    # Three pages joined by a blank line: "aaaa", "bbbb", "cccc".
    text = "aaaa\n\nbbbb\n\ncccc"
    pages = (Page(1, "aaaa", 0, 4), Page(2, "bbbb", 6, 10), Page(3, "cccc", 12, 16))
    runs = stand(Passage(1, 2, 8, text[2:8], "x"), pages)  # from page 1 into page 2
    assert (runs.page, runs.page_last, runs.page_char) == (1, 2, 2)
    last = stand(Passage(2, 8, 14, text[8:14], "x"), pages)  # from page 2 into page 3
    assert (last.page, last.page_last, last.page_char) == (2, 3, 2)
    whole = stand(Passage(2, 6, 10, text[6:10], "x"), pages)  # inside page 2
    assert (whole.page, whole.page_last, whole.page_char) == (2, None, 0)
    # An empty page between has no width: the passage ends on the page that holds its last letter.
    gap = (Page(1, "aaaa", 0, 4), Page(2, "", 6, 6), Page(3, "cccc", 6, 10))
    over = stand(Passage(1, 2, 9, "x" * 7, "x"), gap)
    assert (over.page_last, over.page_char) == (3, 2)


def test_a_file_with_no_pages_names_no_page(tmp_path: Path) -> None:
    path = tmp_path / "örnek.txt"
    path.write_text("Örnek cümle bir. Örnek cümle iki.\n", encoding="utf-8")
    found = read_file(path)
    assert found.passages
    assert {(p.page, p.page_last, p.page_char) for p in found.passages} == {(None, None, None)}


def test_a_page_with_only_a_picture_is_listed_for_text_recognition(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[Line("Örnek metin sayfası. " * 3)], [Picture()], []]))
    assert found.state == "parsed"  # what could be read is read
    assert found.slow_pages == (2,)  # page 3 is blank, not a scan
    assert found.pages_count == 3
    assert (found.pages[1].text, found.pages[2].text) == ("", "")
    assert {passage.page for passage in found.passages} == {1}


def test_a_pdf_of_pictures_only_gives_no_text_and_asks_for_text_recognition(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[Picture()], [Picture(), Line("3")]]))
    assert found.state == "needs_ocr" and found.slow_pages == (1, 2)
    assert found.pages_count == 2
    assert found.text.strip() == "3"


def test_a_pdf_with_blank_pages_only_is_skipped_as_empty(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[], []]))
    assert (found.state, found.reason) == ("skipped", "empty: the file has no text")


def test_the_file_name_does_not_decide_the_kind(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf(REPORT), name="rapor.txt")
    assert found.mime == "application/pdf" and found.pages_count == 3
    assert read(tmp_path, "Örnek düz metin.".encode(), name="sahte.pdf").mime == "text/plain"


LOCKS = ["RC4-128", "AES-128", "AES-256"]


def locked(data: bytes, user_password: str, lock: str = "AES-256") -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    writer.encrypt(user_password, owner_password="örnek-sahip", algorithm=lock)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize("lock", LOCKS)
def test_a_pdf_that_needs_a_password_is_skipped(tmp_path: Path, lock: str) -> None:
    found = read(tmp_path, locked(build_pdf(REPORT), "gizli", lock))
    assert found.state == "skipped"
    assert found.reason == "password-protected: this PDF does not open without a password"
    assert found.sha256 is not None and found.mime == "application/pdf"


@pytest.mark.parametrize("lock", LOCKS)
def test_a_pdf_locked_only_against_editing_is_read(tmp_path: Path, lock: str) -> None:
    found = read(tmp_path, locked(build_pdf(REPORT), "", lock))
    assert found.state == "parsed" and found.pages_count == 3
    assert BODY_1 in found.text


@pytest.mark.parametrize(
    "junk", ["Microsoft Word - ornek rapor.docx", "taslak_son2.pdf", "Untitled", "RAPOR", "  "]
)
def test_a_junk_title_gives_way_to_the_first_heading(tmp_path: Path, junk: str) -> None:
    found = read(tmp_path, build_pdf(REPORT, title=junk))
    assert found.title == "Örnek Rapor 2024"
    assert found.passages[0].context == "Örnek Rapor 2024 > 1. Giriş"


def test_without_a_good_title_or_a_heading_the_file_name_is_the_title(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[Line(BODY_1)]], title="untitled"), name="örnek tutanak.pdf")
    assert found.title == "örnek tutanak"
    assert found.passages[0].context == "örnek tutanak"


def test_a_word_split_at_a_line_end_is_put_back_together(tmp_path: Path) -> None:
    lines = [
        "Gecikmeler yılın üçüncü çeyreğinde belir-",
        "gin biçimde azaldı, ancak long-",
        "term plan değişmedi. Bu long-term hedef aynı kaldı. Ankara-",
        "İstanbul hattı açıldı ve 2024-",
        "2025 dönemi kapandı.",
    ]
    found = read(tmp_path, build_pdf([[Line(line) for line in lines]]))
    assert found.text == (
        "Gecikmeler yılın üçüncü çeyreğinde belirgin\n"
        "biçimde azaldı, ancak long-term\n"  # written with a hyphen elsewhere, so it keeps it
        "plan değişmedi. Bu long-term hedef aynı kaldı. Ankara-\n"  # a capital follows: not a split
        "İstanbul hattı açıldı ve 2024-\n"  # numbers are never joined
        "2025 dönemi kapandı."
    )


def test_a_word_split_across_two_pages_is_left_alone(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[Line("Örnek gecik-")], [Line("meler azaldı.")]]))
    assert [page.text for page in found.pages] == ["Örnek gecik-", "meler azaldı."]


def test_a_lock_this_reader_cannot_open_counts_as_password_protected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def needs_more(self: PdfReader, password: str) -> None:
        raise DependencyError("cryptography>=3.1 is required for AES algorithm")

    monkeypatch.setattr(PdfReader, "decrypt", needs_more)
    found = read(tmp_path, locked(build_pdf(REPORT), ""))
    assert found.state == "skipped" and (found.reason or "").startswith("password-protected")


@pytest.mark.parametrize(
    "data",
    [
        b"%PDF-1.4\n" + b"this is not a pdf at all " * 40,
        build_pdf(REPORT)[:700],
        build_pdf(REPORT).replace(b"/Type /Pages", b"/Type /Xages").replace(b"/Kids", b"/Kidz"),
    ],
)
def test_a_damaged_pdf_is_skipped_with_a_reason(tmp_path: Path, data: bytes) -> None:
    found = read(tmp_path, data)
    assert found.state == "skipped"
    assert (found.reason or "").startswith(("damaged:", "empty:"))


def test_a_pdf_cannot_start_a_program(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """pypdf can pass picture data to a jbig2dec program. The reader switches that off.

    A program is set up first, as if the machine had one. So the test fails on any machine
    when the reader stops switching it off, not only on one where jbig2dec is installed.
    """
    import subprocess

    from pypdf import apply_configuration, get_configuration
    from pypdf.filters import JBIG2Decode

    from record_service.reader.formats import pdf

    program = tmp_path / "jbig2dec"
    program.write_text("#!/bin/sh\nexit 1\n")
    seen: list[str | None] = []
    real = pdf._read

    def spy(*args: object) -> object:
        seen.append(get_configuration().jbig2dec_binary)
        with pytest.raises(DependencyError, match="jbig2dec binary is not available"):
            JBIG2Decode.decode(b"\x00")
        return real(*args)  # type: ignore[arg-type]

    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("the reader tried to start a program")

    monkeypatch.setattr(pdf, "_read", spy)
    monkeypatch.setattr(subprocess, "run", refuse)
    monkeypatch.setattr(subprocess, "Popen", refuse)
    with apply_configuration(jbig2dec_binary=str(program)):
        assert get_configuration().jbig2dec_binary == str(program)
        assert read(tmp_path, build_pdf([[Picture(), Line("Örnek sayfa metni burada.")]])).text
    assert seen == [None]


CONTROL = re.compile("[\x00-\x08\x0e-\x1f\x7f-\x9f]")


def test_control_signs_from_a_pdf_never_reach_text_title_or_author(tmp_path: Path) -> None:
    """A font may map a letter to NUL, BEL or ESC. The database refuses NUL in text."""
    pdf = build_pdf(
        [[Line("Örnek\x00rapor\x07metni\x1b[31m burada duruyor ve okunuyor.", size=15)]],
        title="Örnek\x00Baş\x1b[2Jlık",
        author="Örnek\x00Yazar\x07",
    )
    found = read(tmp_path, pdf)
    assert found.state == "parsed"
    assert found.text == "Örnekrapormetni[31m burada duruyor ve okunuyor."
    for passage in found.passages:
        assert not CONTROL.search(passage.body + passage.context)
    assert (found.title, found.author) == ("ÖrnekBaş[2Jlık", "ÖrnekYazar")


# --- Chrome's PDFs: split Turkish letters, a lost dash, the cookie banner -------------------


def test_turkish_letters_from_a_second_font_stay_in_their_words(tmp_path: Path) -> None:
    lines = [
        "ÖRNEK İSTANBUL",
        "Örnek şifreleme",
        "ağaç",
        "ağaç ve şifre",
        "Örnek Ağaç ile Örnek Şifre",
    ]
    found = read(tmp_path, build_chrome_pdf(lines))
    assert found.text.splitlines() == lines
    # Two words with a real space between them stay two words, one space wide.
    assert "ağaç ve şifre" in found.text and "ağaçve" not in found.text


def test_a_font_switch_inside_one_text_object_never_glues_real_words(tmp_path: Path) -> None:
    # Here the space between words is a glyph of the file, often right after a Turkish letter.
    lines = ["Örnek maaş ve gider", "Son üç yılda", "10 iş günü", "Biz İkimiz", "Örnek Şifre"]
    found = read(tmp_path, build_chrome_pdf(lines, one_object=True))
    assert found.text.splitlines() == lines


def test_a_word_split_by_a_font_switch_inside_one_text_object_is_left_alone(
    tmp_path: Path,
) -> None:
    # No space is made up inside one text object, so there is none to take out.
    found = read(tmp_path, build_chrome_pdf(["ağaç ve şifre"], one_object=True))
    assert found.text == "ağaç ve şifre"


def test_letter_spacing_the_piece_shows_itself_still_joins(tmp_path: Path) -> None:
    # The piece before spaces its letters by 0.12 letter heights, so 0.12 after it is no gap.
    found = read(tmp_path, build_chrome_pdf(["aaağ"], letter_spacing=0.12))
    assert found.text == "aaağ"


def test_a_word_gap_without_a_space_glyph_is_kept_as_a_space(tmp_path: Path) -> None:
    lines = ["173\x0eçalışan", "Örnek Tek, Biz\x0eİkimiz", "Örnek 4\x0eşirket"]
    found = read(tmp_path, build_chrome_pdf(lines))
    assert found.text.splitlines() == ["173 çalışan", "Örnek Tek, Biz İkimiz", "Örnek 4 şirket"]


def test_a_text_object_that_is_a_real_space_glyph_keeps_it(tmp_path: Path) -> None:
    # The space is the first and only glyph of its own text object, after a Turkish letter.
    found = read(tmp_path, build_chrome_pdf(["Örnek Elazığ\x10(Örnek)"]))
    assert found.text == "Örnek Elazığ (Örnek)"


def test_a_gap_after_a_long_piece_is_kept(tmp_path: Path) -> None:
    # A gap of one and a half letter heights is a column, however long the piece before is.
    found = read(tmp_path, build_chrome_pdf(["Toplam tutar\x0bŞubat"]))
    assert found.text == "Toplam tutar Şubat"
    found = read(tmp_path, build_chrome_pdf(["Örnek\x0bşifre"]))
    assert found.text == "Örnek şifre"


def test_a_page_without_type_3_fonts_keeps_every_space(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([[Line("Örnek şifre ve ağaç İş Üç")]]))
    assert found.text == "Örnek şifre ve ağaç İş Üç"


def test_a_piece_that_is_not_only_turkish_letters_keeps_its_space(tmp_path: Path) -> None:
    found = read(tmp_path, build_chrome_pdf(["ab\x0eQ\x0ecd"]))
    assert found.text == "ab Q cd"


def test_a_real_space_after_a_space_is_not_taken_out(tmp_path: Path) -> None:
    # "Örnek" and "ş" are two words with two spaces between them, the second drawn from the
    # second font. pypdf made up nothing here, so nothing is taken out.
    found = read(tmp_path, build_chrome_pdf(["Örnek \x0fşifre"]))
    assert found.text == "Örnek  şifre"


def test_pieces_of_an_ordinary_font_keep_their_spaces(tmp_path: Path) -> None:
    # Two table cells 0.3 letter heights apart, the second one only a Turkish letter.
    cells = ((72.0, "Örnek"), (105.25, "ş"))
    found = read(tmp_path, build_pdf([[Line(cells=cells)]]))
    assert found.text == "Örnek ş"


def test_a_gap_between_turkish_letter_pieces_is_not_closed(tmp_path: Path) -> None:
    # Pieces far apart on the line (two table cells) are not one word.
    found = read(tmp_path, build_chrome_pdf(["Örnek\tşifre"]))
    assert found.text == "Örnek şifre"


def test_a_dash_between_digits_without_a_letter_in_the_font_comes_back(tmp_path: Path) -> None:
    lines = ["Kucuk 1\ue0892 ajan", "Standart 3\ue0894 hafta"]
    found = read(tmp_path, build_chrome_pdf(lines))
    assert "1–2 ajan" in found.text and "3–4 hafta" in found.text
    assert "12 ajan" not in found.text and "34 hafta" not in found.text
    assert not any("\ue000" <= char <= "\uf8ff" for char in found.text)


def test_an_unknown_glyph_between_digits_never_glues_the_numbers(tmp_path: Path) -> None:
    # This glyph is a dot, not a bar: it cannot be known to be a dash, so it is a space.
    found = read(tmp_path, build_chrome_pdf(["Toplam 7\ue0818 kalem"]))
    assert "7 8 kalem" in found.text
    assert "78" not in found.text


COOKIE_PAGE: list[Item] = [
    Line("Örnek Site çerez kullanır. Kabul et"),
    Line("Örnek Başlık", size=20),
    Line("Bu sayfa Örnek Yapı A.Ş. için hazırlandı."),
    Line("Bir sonraki satır da gövde metnidir."),
]


def test_a_cookie_banner_is_left_out_and_counted(tmp_path: Path) -> None:
    found = read(tmp_path, build_pdf([COOKIE_PAGE]))
    assert "çerez" not in found.text and "Kabul et" not in found.text
    assert "Bu sayfa Örnek Yapı A.Ş. için hazırlandı." in found.text
    assert all("çerez" not in passage.body for passage in found.passages)
    assert found.cut == (
        "left out 1 block taken to be a cookie or consent notice "
        "(short, with a cookie word and an accept or settings word)",
    )


def test_a_short_paragraph_with_a_consent_word_inside_a_longer_word_stays(tmp_path: Path) -> None:
    page: list[Item] = [
        Line("Örnek Başlık", size=20),
        Line("Örnek Site çerez kullanır; analitik çerezler yalnızca onayınızla çalışır."),
        Line("Örnek Alt Başlık", size=15),
        Line("Ayarları değiştirmek için ÇEREZ AYARLARI"),
    ]
    found = read(tmp_path, build_pdf([page]))
    assert "onayınızla" in found.text
    assert "ÇEREZ AYARLARI" not in found.text  # a settings line is a notice
    assert len(found.cut) == 1 and found.cut[0].startswith("left out 1 block ")


def test_notice_words_in_capitals_and_a_table_are_judged_right() -> None:
    from record_service.reader.notices import is_notice
    from record_service.reader.passages import Block

    assert is_notice(Block("text", "ÇEREZ TERCİHLERİ: KABUL ET"))
    assert is_notice(Block("heading", "Çerez tercihi"))
    assert is_notice(Block("text", "ÇEREZ TERCİHİ"))
    assert not is_notice(Block("table", "Çerez | Kabul et"))


def test_a_body_paragraph_that_mentions_cookies_stays(tmp_path: Path) -> None:
    long = (
        "Örnek Yapı A.Ş. internet sitesinde çerez kullanımına ilişkin bir bölüm yer alır; "
        "bu bölüm hangi verilerin neden saklandığını, ne kadar süre tutulduğunu ve kullanıcının "
        "bunları nasıl silebileceğini ayrıntılı biçimde anlatır, kabul ve onay konularını da "
        "ele alır, ayar sayfasına nasıl gidileceğini gösterir."
    )
    short = "Çerez politikası ayrı bir belgedir."
    page: list[Item] = [Line("Örnek Başlık", size=20), Line(long[:90]), Line(long[90:])]
    page += [Line("Örnek Alt Başlık", size=15), Line(short)]
    found = read(tmp_path, build_pdf([page]))
    assert "çerez kullanımına" in found.text and short in found.text
    assert found.cut == ()


def test_a_cookie_banner_in_a_saved_html_page_is_left_out_and_counted(tmp_path: Path) -> None:
    page = (
        "<html><head><title>Örnek Site</title></head><body>"
        "<h1>Örnek Başlık</h1><p>Bu sayfa Örnek Yapı A.Ş. için hazırlandı.</p>"
        '<div role="region" style="position: fixed; bottom: 14px"><div>Çerez tercihi</div>'
        "<p>Örnek Site çerez kullanır. Kabul et</p><button>Reddet</button></div>"
        "</body></html>"
    )
    path = tmp_path / "sayfa.html"
    path.write_text(page, encoding="utf-8")
    found = read_file(path)
    check_result(found)
    assert "Bu sayfa Örnek Yapı A.Ş. için hazırlandı." in found.text
    assert "çerez" not in found.text.lower() and "Çerez" not in found.text
    assert len(found.cut) == 1 and found.cut[0].startswith("left out 2 blocks")


# --- the guards of the space rule, one by one ----------------------------------------------


def _mend_case(*, begin_given: bool = True, gap: float = 0.0, real_space: bool = False) -> str:
    """Runs the space rule on ' ş' after a Turkish-letter piece, `gap` letter heights apart."""
    from pypdf import PdfReader as Reader

    from record_service.reader.formats.pdf import _Begin, _mend, _Piece
    from record_service.reader.formats.pdf_glyphs import FontFacts

    page = Reader(io.BytesIO(build_chrome_pdf(["aş"]))).pages[0]
    fonts: Any = page["/Resources"]["/Font"]  # type: ignore[index]
    main, second = FontFacts(fonts["/Fm"].get_object()), FontFacts(fonts["/Ft"].get_object())
    height = 22.0
    code = next(c for c in range(1, 40) if second.char_of(c) == "ş")
    before = _Piece("ğ", main, 100.0, 0.0, object=1)
    lead = bytes([next(c for c in range(1, 40) if second.char_of(c) == " "), code])
    begin = (
        _Begin(2, lead if real_space else bytes([code]), [(100.0 + gap * height, bytes([code]))])
        if begin_given
        else None
    )
    place = (100.0 + gap * height, 0.0, height)
    text, _ = _mend(" ş", place, fonts["/Ft"], second, before, begin)
    return text


def test_a_space_that_is_the_first_glyph_of_the_piece_stays() -> None:
    assert _mend_case(real_space=True) == " ş"


def test_the_space_rule_needs_what_the_operators_showed() -> None:
    assert _mend_case() == "ş"
    assert _mend_case(begin_given=False) == " ş"


def test_a_piece_that_starts_before_the_end_of_the_one_before_keeps_its_space() -> None:
    assert _mend_case(gap=-0.05) == "ş"
    assert _mend_case(gap=-0.3) == " ş"
    assert _mend_case(gap=0.3) == " ş"


def test_lower_case_consent_words_with_a_dotless_i_are_found() -> None:
    from record_service.reader.notices import is_notice
    from record_service.reader.passages import Block

    assert is_notice(Block("text", "çerez ayarları"))
    assert is_notice(Block("text", "ÇEREZ AYARLARI"))


# --- letter-spaced capitals ------------------------------------------------------------------
#
# The real files draw a spaced label one letter at a time, each at the same step from the one
# before (the label font is monospace, the space glyph as wide as a letter). pypdf writes a
# space for every step that is wider than a space. The rule reads the steps, not the letters.

LABEL: dict[str, Any] = {"mono": True, "size": 10.5}


def test_a_letter_spaced_heading_as_on_the_covers_comes_out_whole(tmp_path: Path) -> None:
    # Spacing of 0.12: pypdf makes up a space only before the Turkish letters ("Ö RNEK İ ÇİN").
    lines = ["ÖRNEK İÇİN", "DERE İSTANBUL İÇİN HAZIRLANDI"]
    found = read(tmp_path, build_chrome_pdf(lines, letter_spacing=0.12, **LABEL))
    assert found.text.splitlines() == lines


def test_a_letter_spaced_heading_as_on_the_web_pages_comes_out_whole(tmp_path: Path) -> None:
    # Spacing of 0.3: pypdf makes up a space between every two letters ("Ö R N E K  İ Çİ N").
    lines = ["ÖRNEK İÇİN", "DERE İSTANBUL"]
    for one_object in (False, True):
        data = build_chrome_pdf(lines, letter_spacing=0.3, one_object=one_object, **LABEL)
        assert read(tmp_path, data).text.splitlines() == lines


def test_a_normal_sentence_next_to_a_spaced_heading_is_unchanged(tmp_path: Path) -> None:
    body = ["Örnek şifre ve cümle, ağaç.", "İkinci satır: ıslak çiçek A B C", "Örnek\x0eşifre"]
    lines = ["ÖRNEK İÇİN", *body]
    data = build_chrome_pdf(lines, letter_spacing=0.3, spaced_lines={0}, **LABEL)
    found = read(tmp_path, data)
    assert found.text.splitlines() == ["ÖRNEK İÇİN", *body[:2], "Örnek şifre"]


def test_a_clearly_larger_gap_inside_a_spaced_heading_stays_a_space(tmp_path: Path) -> None:
    # No space glyph between the words, only a gap of 1.5 letter heights more than the step.
    for spacing in (0.12, 0.3):
        data = build_chrome_pdf(["ÖRNEK\x0bİÇİN"], letter_spacing=spacing, **LABEL)
        assert read(tmp_path, data).text == "ÖRNEK İÇİN"


def test_a_short_word_with_the_spacing_of_a_long_run_on_its_line_is_joined(
    tmp_path: Path,
) -> None:
    # "SÖZ" alone has two equal steps. Its line has "SINAV" with the same four, and pypdf made
    # up spaces there, so the line is spaced.
    data = build_chrome_pdf(["SÖZ\x0bSINAV"], letter_spacing=0.3, **LABEL)
    assert read(tmp_path, data).text == "SÖZ SINAV"


def test_one_letter_words_with_a_normal_word_gap_stay_apart(tmp_path: Path) -> None:
    # "A B" style: one-letter words with a gap of 0.3 and no space glyph. Two steps are not
    # a run, and letters set far apart (a row of one-letter cells) are not letter spacing.
    lines = ["Örnek A\x0eB notu", "A\x0eB\x0eC", "A\tB\tC\tD\tE"]
    found = read(tmp_path, build_chrome_pdf(lines))
    assert found.text.splitlines() == ["Örnek A B notu", "A B C", "A B C D E"]


def test_text_drawn_with_character_spacing_set_is_not_guessed_at(tmp_path: Path) -> None:
    # With Tc set the step no longer says how wide the letters are, so the rule does nothing.
    data = build_chrome_pdf(["ÖRNEK İÇİN"], letter_spacing=0.3, tc=0.1, **LABEL)
    assert read(tmp_path, data).text == "Ö RNEK İÇİN"


def test_a_spaced_heading_with_letters_from_a_second_font_in_one_object_stays_whole(
    tmp_path: Path,
) -> None:
    found = read(
        tmp_path, build_chrome_pdf(["ÖZ İÇİN"], letter_spacing=0.3, one_object=True, **LABEL)
    )
    assert found.text == "ÖZ İÇİN"


def test_a_text_string_is_turned_back_into_the_bytes_it_came_from() -> None:
    from pypdf.generic import create_string_object

    from record_service.reader.formats.pdf import _raw

    # A literal string with byte 0x80 reads as a bullet; encoding that as latin-1 gave "?".
    string = create_string_object(b"\x80")
    assert str(string) == "•"
    assert _raw(b"Tj", [string]) == b"\x80"
    assert _raw(b"Tj", [b"\x80\x81"]) == b"\x80\x81"
    assert _raw(b"TJ", [[b"ab", -20]]) == b"ab"
    assert _raw(b"Tj", [5]) is None


def _chunks(letters: str, *, start: float, step: float, space: bool = False, y: float = 0.0) -> Any:
    from record_service.reader.formats.pdf import _Chunk

    return [
        _Chunk(char, start + number * step, y, 10.0, space and number == 0, 0.6, 0.6)
        for number, char in enumerate(letters)
    ]


def test_a_made_up_space_at_the_end_of_a_piece_goes_when_the_next_piece_continues_the_step() -> (
    None
):
    from record_service.reader.formats.pdf import _close_runs, _Part

    # "DE" ends with a made-up space, "RE" begins with one: one gap, two spaces, step 7.
    first = _Part("DE ", _chunks("DE", start=0, step=7), end_space=True)
    second = _Part(" RE", _chunks("RE", start=14, step=7, space=True))
    _close_runs([first, second])
    assert first.written() + second.written() == "DERE"


def test_a_step_that_changes_size_or_baseline_is_not_compared() -> None:
    from record_service.reader.formats.pdf import _Chunk, _close_runs, _Part

    def part(**move: float) -> list[_Part]:
        chunks = _chunks("DER", start=0, step=7)
        chunks.append(
            _Chunk("E", 21 + move.get("x", 0), move.get("y", 0), move.get("h", 10), True, 0.6, 0.6)
        )
        return [_Part(" ".join("DER"), chunks[:3]), _Part(" E", chunks[3:])]

    for move in ({}, {"y": 2.0}, {"h": 12.0}):
        parts = part(**move)
        _close_runs(parts)
        joined = "".join(item.written() for item in parts)
        assert joined == ("DERE" if not move else "DER E"), move


def test_letters_drawn_almost_on_top_of_each_other_are_not_letter_spacing() -> None:
    from record_service.reader.formats.pdf import _Chunk, _close_runs, _Part

    # Steps of 0.1 and of 2.0 letter heights are equal runs too, but not spacing of letters.
    for step in (1.0, 20.0):
        chunks = [
            _Chunk(char, number * step, 0.0, 10.0, number > 0, 0.6, 0.6)
            for number, char in enumerate("DERE")
        ]
        part = _Part("D E R E", chunks)
        _close_runs([part])
        assert part.written() == "D E R E", step


def test_one_letter_words_at_a_gap_of_a_space_or_more_stay_apart(tmp_path: Path) -> None:
    # Four or more at an even step, no space glyph, the gap after each letter as wide as the
    # font's space (0.3 here). Equal steps alone would read these as one word.
    lines = ["A\x0eB\x0eC\x0eD", "Örnek a\x0eb\x0ec\x0ed\x0ee notu", "o\x0eo\x0eo\x0eo"]
    found = read(tmp_path, build_chrome_pdf(lines))
    assert found.text.splitlines() == ["A B C D", "Örnek a b c d e notu", "o o o o"]


def test_a_row_of_one_digit_cells_at_a_normal_gap_stays_apart(tmp_path: Path) -> None:
    # Helvetica, 11 points: a step of 1.0 letter heights, the gap 1.6 times the font's space.
    cells = ((72.0, "Örnek"), *((140.0 + k * 11, digit) for k, digit in enumerate("101101")))
    found = read(tmp_path, build_pdf([[Line(cells=cells)]]))
    assert found.text == "Örnek 1 0 1 1 0 1"
    row = tuple((72.0 + k * 11, letter) for k, letter in enumerate("ABCDE"))
    assert read(tmp_path, build_pdf([[Line(cells=row)]])).text == "A B C D E"


def test_a_run_without_made_up_spaces_lends_its_step_to_nobody(tmp_path: Path) -> None:
    # "2026" touches (nothing made up). "ÖZE" is two steps of the same size with a made-up
    # space inside. Only a run that really had made-up spaces may lend its step.
    data = build_chrome_pdf(["2026\x0bÖZE"], letter_spacing=0.12, **LABEL)
    assert read(tmp_path, data).text == "2026 Ö ZE"
    # With made-up spaces in the long run ("2026" spaced wide), "ÖZE" is joined.
    data = build_chrome_pdf(["2026\x0bÖZE"], letter_spacing=0.3, **LABEL)
    assert read(tmp_path, data).text == "2026 ÖZE"


# ---------- a range of pages, and the count ----------


def numbered(count: int) -> bytes:
    return build_pdf(
        [
            [Line(f"Sayfa {i}", size=15), Line(f"Örnek cümle sayfa {i} için yazıldı.")]
            for i in range(1, count + 1)
        ]
    )


def test_a_range_of_pages_is_read_with_the_numbers_it_has_in_the_whole_file(tmp_path: Path) -> None:
    path = tmp_path / "uzun.pdf"
    path.write_bytes(numbered(7))
    found = read_file(path, pages=(3, 5))
    check_range(found, 3, 5)
    assert found.state == "parsed" and found.pages_count == 3
    assert [page.number for page in found.pages] == [3, 4, 5]
    assert [p.page for p in found.passages] == [3, 4, 5]
    assert "sayfa 4 için" in found.text and "sayfa 2 için" not in found.text
    assert "sayfa 6 için" not in found.text
    # The same hash as the whole file: the part is checked against the file it came from.
    assert found.sha256 == read_file(path).sha256
    # A range that runs past the end is cut to it.
    assert [page.number for page in read_file(path, pages=(6, 50)).pages] == [6, 7]


def check_range(found: ReadResult, first: int, last: int) -> None:
    """The promises of check_result, for pages that start at `first`."""
    assert found.text == "\n\n".join(page.text for page in found.pages)
    for passage in found.passages:
        assert found.text[passage.start_char : passage.end_char] == passage.body
        assert first <= (passage.page or 0) <= last


def test_a_range_past_the_end_of_the_file_is_damaged(tmp_path: Path) -> None:
    path = tmp_path / "kısa.pdf"
    path.write_bytes(numbered(3))
    found = read_file(path, pages=(4, 10))
    assert found.state == "skipped" and (found.reason or "").startswith("damaged:")


def test_a_range_of_a_file_that_is_not_a_pdf_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "örnek.txt"
    path.write_text("Örnek cümle.\n", encoding="utf-8")
    found = read_file(path, pages=(1, 2))
    assert found.state == "skipped" and (found.reason or "").startswith("a kind we do not read")


def test_the_page_count_comes_with_the_hash_and_no_text(tmp_path: Path) -> None:
    path = tmp_path / "uzun.pdf"
    path.write_bytes(numbered(120))
    counted = count_pages(path)
    assert (counted.pages_count, counted.mime) == (120, "application/pdf")
    assert counted.sha256 == read_file(path, pages=(1, 1)).sha256
    assert counted.bytes == path.stat().st_size


def test_a_file_that_is_not_a_pdf_the_reader_can_open_counts_no_pages(tmp_path: Path) -> None:
    text = tmp_path / "örnek.txt"
    text.write_text("Örnek cümle.\n", encoding="utf-8")
    assert count_pages(text).pages_count == 0 and count_pages(text).mime == "text/plain"
    damaged = tmp_path / "bozuk.pdf"
    damaged.write_bytes(b"%PDF-1.7\nnot really")
    assert count_pages(damaged).pages_count == 0
    assert count_pages(damaged).sha256 is not None
    empty = tmp_path / "boş.pdf"
    empty.write_bytes(b"")
    assert count_pages(empty).pages_count == 0 and count_pages(empty).sha256 is None
    assert count_pages(tmp_path / "yok.pdf").pages_count == 0
