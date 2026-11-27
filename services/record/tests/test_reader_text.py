"""Plain text, Markdown and CSV. Every sample is written here, with invented content."""

import codecs
import os
from datetime import date
from pathlib import Path

import pytest
from reader_checks import check_result

from record_service.reader import ReadResult, read_file

pytestmark = pytest.mark.usefixtures("no_network")

LETTERS = "ı İ ş Ş ğ Ğ ç Ç ö Ö ü Ü"
NOTE = (
    f"Örnek Belediyesi toplantı notu. Harfler: {LETTERS}.\n\n"
    "Dr. Örnek Yılmaz ve Örnek Yapı A.Ş. temsilcisi katıldı. Tutar 1.250,75 TL olarak "
    "12.03.2025 tarihinde ödendi. Bu not bir örnek için yazıldı ve gerçek değildir.\n"
)


def read(tmp_path: Path, name: str, data: bytes, mime: str | None = None) -> ReadResult:
    path = tmp_path / name
    path.write_bytes(data)
    found = read_file(path, mime=mime)
    check_result(found)
    return found


@pytest.mark.parametrize(
    ("data", "encoding"),
    [
        (NOTE.encode("utf-8"), "utf-8"),
        (codecs.BOM_UTF8 + NOTE.encode("utf-8"), "utf-8-sig"),
        (NOTE.encode("iso-8859-9"), "iso-8859-9"),
        # Curly quotes and a long dash exist in Windows-1254 and not in ISO-8859-9.
        (NOTE.replace("Harfler", "“Harfler” —").encode("cp1254"), "windows-1254"),
        (NOTE.encode("utf-16"), "utf-16"),
        (NOTE.replace("\n", "\r\n").encode("utf-8"), "utf-8"),
    ],
)
def test_turkish_letters_survive_every_encoding(tmp_path: Path, data: bytes, encoding: str) -> None:
    found = read(tmp_path, "not.txt", data)
    assert found.state == "parsed"
    assert found.encoding == encoding
    assert LETTERS in found.text
    assert "\r" not in found.text and "\ufeff" not in found.text
    assert found.text.startswith("Örnek Belediyesi") and found.text.endswith("gerçek değildir.")
    assert (found.lang, found.mime, found.pages_count) == ("tr", "text/plain", 1)
    assert found.bytes == len(data)


@pytest.mark.parametrize(
    ("name", "text"),
    [
        ("not.txt", "Örnek metin[31m burada,\tsekme kalır.\nYeni, satır."),
        ("not.md", "Örnek metin[31m burada,\tsekme kalır.\nYeni, satır."),
        ("not.csv", "Örnek metin[31m burada | sekme kalır.\nYeni | satır."),
    ],
)
def test_control_signs_are_removed_from_text_files(tmp_path: Path, name: str, text: str) -> None:
    """BEL, ESC, DEL and the C1 signs are not writing. Tabs and line breaks stay."""
    data = "Örnek\x07 metin\x1b[31m burada\x7f,\tsekme\x9b kalır\ufeff.\r\nYeni, satır.".encode()
    found = read(tmp_path, name, data)
    assert (found.state, found.text) == ("parsed", text)


def test_control_signs_in_the_file_name_never_reach_the_title(tmp_path: Path) -> None:
    path = tmp_path / "not.txt"
    path.write_bytes("Kısa bir not.".encode())
    assert read_file(path, name="Örnek\x00not\x1b[2J.txt").title == "Örneknot[2J"
    assert read_file(path, name="\x00\x07.txt").title == ".txt"
    assert read_file(path, name="\x00\x07").title == "(no name)"


BIDI_CONTROLS = "".join(chr(sign) for sign in [*range(0x202A, 0x202F), *range(0x2066, 0x206A)])


def test_signs_that_turn_text_around_on_screen_are_removed_and_the_marks_stay(
    tmp_path: Path,
) -> None:
    """U+202E shows "fdp.exe" as "exe.pdf". A person would read what the stored text is not.

    The left-to-right and right-to-left marks (U+200E, U+200F, U+061C) turn nothing around.
    Hebrew and Arabic text needs them, so they stay everywhere.
    """
    marks = "\u200e\u200f\u061c"
    text = f"# Örnek{BIDI_CONTROLS} başlık\n\nÖrnek \u202efdp.exe\u202c metin. שלום{marks} مرحبا.\n"
    path = tmp_path / "yon.md"
    path.write_bytes(text.encode())
    found = read_file(path, name=f"Örnek\u202e{BIDI_CONTROLS}not.md")
    check_result(found)
    assert found.title == "Örnek başlık"
    assert found.text == f"# Örnek başlık\n\nÖrnek fdp.exe metin. שלום{marks} مرحبا."
    assert all(passage.context == "Örnek başlık" for passage in found.passages)
    path.write_bytes(b"Bir not.")
    assert read_file(path, name=f"Örnek\u202e{BIDI_CONTROLS}not.md").title == "Örneknot"


def test_facts_of_a_plain_text_file(tmp_path: Path) -> None:
    found = read(tmp_path, "not.txt", NOTE.encode())
    assert found.title == "not" and found.author is None  # no title inside: the file name
    assert found.sha256 is not None and len(found.sha256) == 64


def test_the_date_of_the_kept_copy_on_disk_is_never_the_files_date(tmp_path: Path) -> None:
    """After a download the copy's date is the download's. A zero date on disk is 1970."""
    path = tmp_path / "not.txt"
    path.write_bytes(NOTE.encode())
    os.utime(path, (0, 0))
    found = read_file(path)
    assert (found.doc_date, found.doc_date_basis) == (None, "none")
    given = read_file(path, file_date=date(2024, 5, 6))
    assert (given.doc_date, given.doc_date_basis) == (date(2024, 5, 6), "file")
    # A date the file states itself still comes first.
    stated = tmp_path / "rapor.md"
    stated.write_text("---\ndate: 12.03.2025\n---\n\n# Örnek\n\nmetin")
    found = read_file(stated, file_date=date(2024, 5, 6))
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")


def test_one_stray_byte_does_not_turn_a_utf8_file_into_nonsense(tmp_path: Path) -> None:
    data = NOTE.encode() + b"\xff" + NOTE.encode()
    found = read(tmp_path, "bozuk.txt", data)
    assert found.encoding == "utf-8"
    assert found.text.count(LETTERS) == 2 and "�" in found.text
    # A Turkish file in an old code page is still read as one, not taken for broken UTF-8.
    old = read(tmp_path, "eski.txt", NOTE.encode("iso-8859-9"))
    assert old.encoding == "iso-8859-9" and LETTERS in old.text


MARKDOWN = """---
title: "Örnek Proje Raporu"
author: Örnek Yazar
date: 12.03.2025
---

# Örnek Proje Raporu

Bu rapor **Örnek Belediyesi** için yazıldı. ![logo](https://example.invalid/logo.png)

Alt Başlık
----------

Ayrıntı için [bağlantı](https://example.invalid/sayfa) verildi.

```
# bu bir başlık değil
| bu | tablo | değil |
```

## [Bütçe](https://example.invalid/butce) ve `süre`

| Kalem | Tutar |
|:------|------:|
| Örnek Köprü | 1.250,75 |
"""


def test_markdown_headings_tables_code_and_stated_facts(tmp_path: Path) -> None:
    found = read(tmp_path, "rapor.md", MARKDOWN.encode())
    assert found.state == "parsed" and found.mime == "text/markdown"
    assert (found.title, found.author) == ("Örnek Proje Raporu", "Örnek Yazar")
    assert (found.doc_date, found.doc_date_basis) == (date(2025, 3, 12), "stated")
    contexts = [passage.context for passage in found.passages]
    assert contexts == [
        "Örnek Proje Raporu",
        "Örnek Proje Raporu",
        "Örnek Proje Raporu > Alt Başlık",
        "Örnek Proje Raporu > Bütçe ve süre > Kalem | Tutar",
    ]
    assert "# bu bir başlık değil" in found.passages[2].body
    assert found.passages[3].body.endswith("| Örnek Köprü | 1.250,75 |")
    # Markdown is kept as written: nothing is rendered and no address is followed.
    assert "![logo](https://example.invalid/logo.png)" in found.text


def test_markdown_is_believed_from_the_stated_type_when_the_name_says_nothing(
    tmp_path: Path,
) -> None:
    found = read(tmp_path, "yukleme-0001", b"# \xc3\x96rnek\n\nMetin.\n", mime="text/markdown")
    assert found.mime == "text/markdown" and found.title == "Örnek"


def test_the_original_name_is_a_hint_when_the_kept_copy_has_another_name(
    tmp_path: Path,
) -> None:
    path = tmp_path / "3f9a1c"  # a kept copy is named by its key, not by its file name
    path.write_bytes("# Örnek Başlık\n\nMetin burada.\n".encode())
    found = read_file(path, name="toplantı notu.md")
    assert found.mime == "text/markdown"
    untitled = tmp_path / "7b2e"
    untitled.write_bytes("Başlıksız kısa not.".encode())
    assert read_file(untitled, name="örnek not.txt").passages[0].context == "örnek not"


CSV_ROWS = [
    "Proje;Tutar (TL);Tarih;Not",
    'Örnek Köprü;1.250,75;12.03.2025;"İlk ödeme; gecikmeli"',
    "Örnek Yol;980,00;01.04.2025;",
    ";;;",
    'Örnek Okul;12.500,00;15.04.2025;"İki satırlı\nnot"',
]


def test_csv_with_turkish_numbers_is_one_table_on_one_page(tmp_path: Path) -> None:
    found = read(tmp_path, "odemeler.csv", "\r\n".join(CSV_ROWS).encode("cp1254"))
    assert found.state == "parsed" and found.mime == "text/csv"
    assert found.text.split("\n") == [
        "Proje | Tutar (TL) | Tarih | Not",
        "Örnek Köprü | 1.250,75 | 12.03.2025 | İlk ödeme; gecikmeli",
        "Örnek Yol | 980,00 | 01.04.2025 |",
        "Örnek Okul | 12.500,00 | 15.04.2025 | İki satırlı not",
    ]
    assert [p.context for p in found.passages] == ["odemeler > Proje | Tutar (TL) | Tarih | Not"]
    assert found.pages_count == 1


def test_a_long_csv_is_cut_between_rows_and_every_piece_names_the_columns(
    tmp_path: Path,
) -> None:
    rows = ["Ad,Tutar,Tarih"] + [f"Örnek {n},{n}.5,2025-03-{n % 28 + 1:02d}" for n in range(300)]
    found = read(tmp_path, "uzun.csv", "\n".join(rows).encode())
    assert len(found.passages) > 5
    assert {p.context for p in found.passages} == {"uzun > Ad | Tutar | Tarih"}
    assert all(p.body.split("\n")[-1].count("|") == 2 for p in found.passages)


def test_a_csv_without_a_header_row_names_no_columns(tmp_path: Path) -> None:
    found = read(tmp_path, "sayilar.csv", b"1;2;3\n4;5;6\n")
    assert [p.context for p in found.passages] == ["sayilar"]


def test_a_csv_with_a_quote_that_never_closes_is_still_read(tmp_path: Path) -> None:
    rows = ["Ad;Not", 'Örnek A;"açık kalan tırnak'] + [f"Örnek {n};{'x' * 600}" for n in range(300)]
    found = read(tmp_path, "bozuk.csv", "\n".join(rows).encode())
    assert found.state == "parsed"
    assert "Örnek 299 |" in found.text


def test_a_formula_in_a_cell_is_text_and_nothing_is_worked_out(tmp_path: Path) -> None:
    found = read(tmp_path, "formul.csv", b'Ad;Deger\n\xc3\x96rnek;=1+1\nKomut;=cmd|"/c calc"!A1\n')
    assert "=1+1" in found.text and "2" not in found.text
