"""A file is read from its stored copy, and the stored copy has no file-name extension: its key
is brains/<brain id>/raw/<sha256> in the folder and on R2 (storage.raw_key), and the copy that
R2 hands out is called "raw". What kind a file is comes from the record (its name, its content
type) and its first bytes, never from the stored key. Every kind here is stored under that key,
as storage really names it, and read back."""

import asyncio
import sys
import zipfile
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fake_r2 import FakeR2, fake_r2
from office_builder import (
    Cell,
    Formula,
    Slide,
    build_docx,
    build_pptx,
    build_xlsx,
    sheet_xml,
    w_heading,
    w_para,
)
from pdf_builder import Line, build_pdf

from record_service import runner
from record_service.r2 import R2Storage
from record_service.reader import ReadResult, read_file
from record_service.reading.isolate import read_in_child
from record_service.reading.wire import Reading
from record_service.reasons import code_of
from record_service.settings import ReadLimits
from record_service.storage import LocalStorage, Storage, raw_key

BRAIN = "00000000-0000-4000-8000-00000000000a"
WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
SLIDES = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

PNG = b"\x89PNG\r\n\x1a\n" + bytes(range(64))


def two_sheets() -> bytes:
    rows_a: list[list[Cell]] = [["Ürün", "Fiyat"], ["Örnek Masa", 1250], ["Örnek Sandalye", 480]]
    rows_b: list[list[Cell]] = [["Depo", "Adet"], ["Örnek İzmir deposu", Formula("2*50", 100)]]
    return build_xlsx(
        [("Fiyat Listesi", sheet_xml(rows_a)), ("Stok", sheet_xml(rows_b))],
        title="Örnek Fiyat Listesi",
    )


def a_zip() -> bytes:
    out = BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("a.txt", "Örnek")
    return out.getvalue()


def a_macro_workbook() -> bytes:
    """An .xlsm: the same workbook, its main part typed as macro-enabled in [Content_Types].xml."""
    plain = zipfile.ZipFile(BytesIO(two_sheets()))
    out = BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for item in plain.namelist():
            body = plain.read(item)
            if item == "[Content_Types].xml":
                body = body.replace(
                    b"spreadsheetml.sheet.main+xml", b"ms-excel.sheet.macroEnabled.main+xml"
                ).replace(
                    b"application/vnd.openxmlformats-officedocument.ms-excel",
                    b"application/vnd.ms-excel",
                )
            z.writestr(item, body)
    data = out.getvalue()
    assert b"macroEnabled" in zipfile.ZipFile(BytesIO(data)).read("[Content_Types].xml")
    return data


def an_ods() -> bytes:
    """An OpenDocument spreadsheet: a zip whose first member, stored, is `mimetype`."""
    out = BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("mimetype", "application/vnd.oasis.opendocument.spreadsheet")
        z.writestr("content.xml", "<office:document-content>Örnek</office:document-content>")
    return out.getvalue()


def an_old_xls() -> bytes:
    """The header of an old Office (OLE) file, then filler."""
    return b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + bytes(range(256)) * 4


# name, content type, bytes, what must be true of the result
Check = Callable[[ReadResult], None]


def _has(*words: str) -> Check:
    def check(found: ReadResult) -> None:
        assert found.state == "parsed", (found.state, found.reason)
        for word in words:
            assert word in found.text, (word, found.text)

    return check


def _is(state: str) -> Check:
    def check(found: ReadResult) -> None:
        assert found.state == state, (found.state, found.reason)

    return check


def _skipped_because(reason: str, code: str) -> Check:
    def check(found: ReadResult) -> None:
        assert found.state == "skipped", (found.state, found.reason)
        assert reason in (found.reason or ""), found.reason
        assert code_of(found.reason, found.state) == code

    return check


def _two_pages(found: ReadResult) -> None:
    _has("Örnek Masa", "Örnek İzmir deposu", "100")(found)
    assert len(found.pages) == 2


KINDS: list[tuple[str, str | None, bytes, Check]] = [
    ("fiyat.xlsx", SHEET, two_sheets(), _two_pages),
    ("fiyat.xlsx", None, two_sheets(), _two_pages),
    (
        "rapor.docx",
        WORD,
        build_docx(w_heading("Örnek Rapor") + w_para("Örnek metin.")),
        _has("Örnek metin."),
    ),
    (
        "sunu.pptx",
        SLIDES,
        build_pptx([Slide(lines=("Örnek slayt metni",))]),
        _has("Örnek slayt metni"),
    ),
    (
        "rapor.pdf",
        "application/pdf",
        build_pdf([[Line("Örnek PDF satırı. İkinci cümle.")]]),
        _has("Örnek PDF satırı"),
    ),
    ("liste.csv", "text/csv", "ad,şehir\nÖrnek A.Ş.,İzmir\n".encode(), _has("Örnek A.Ş.", "İzmir")),
    ("not.txt", "text/plain", "Örnek düz metin.\n".encode(), _has("Örnek düz metin.")),
    ("not.md", "text/markdown", "# Örnek\n\nMetin burada.\n".encode(), _has("Metin burada.")),
    (
        "sayfa.html",
        "text/html",
        b"<html><body><p>Ornek sayfa metni.</p></body></html>",
        _has("Ornek sayfa metni."),
    ),
    (
        "makro.xlsm",
        "application/vnd.ms-excel.sheet.macroEnabled.12",
        a_macro_workbook(),
        _two_pages,
    ),
    ("makro.xlsm", None, a_macro_workbook(), _two_pages),
    (
        "eski.xls",
        "application/vnd.ms-excel",
        an_old_xls(),
        _skipped_because("an old Office file (.doc, .xls, .ppt)", "unsupported"),
    ),
    (
        "tablo.ods",
        "application/vnd.oasis.opendocument.spreadsheet",
        an_ods(),
        _skipped_because("this kind of sheet is not read yet", "unsupported"),
    ),
    (
        "tablo.ods",
        None,
        an_ods(),
        _skipped_because("this kind of sheet is not read yet", "unsupported"),
    ),
    ("arsiv.zip", "application/zip", a_zip(), _is("skipped")),
    ("resim.png", "image/png", PNG, _is("needs_ocr")),
]
IDS = [f"{n}-{m or 'no-mime'}" for n, m, _, _ in KINDS]


def _store_local(tmp_path: Path) -> Storage:
    return LocalStorage(tmp_path / "store")


def _upload_and_read(
    store: Storage, data: bytes, name: str, mime: str | None, tmp_path: Path
) -> ReadResult:
    """The way a record is kept: the file goes under raw_key, and is read from that key."""
    import hashlib

    sha = hashlib.sha256(data).hexdigest()
    key = raw_key(BRAIN, sha)
    assert "." not in key.rsplit("/", 1)[-1]  # storage names it with no extension
    source = tmp_path / "up" / "incoming"
    source.parent.mkdir(exist_ok=True)
    source.write_bytes(data)
    store.put_file(key, source)
    with store.local_copy(key) as stored:
        assert stored.suffix == ""
        return read_file(stored, mime=mime, name=name)


@pytest.mark.usefixtures("no_network")
@pytest.mark.parametrize(("name", "mime", "data", "check"), KINDS, ids=IDS)
def test_every_kind_reads_from_local_storage_under_an_extension_less_key(
    tmp_path: Path, name: str, mime: str | None, data: bytes, check: Check
) -> None:
    check(_upload_and_read(_store_local(tmp_path), data, name, mime, tmp_path))


@pytest.mark.parametrize(("name", "mime", "data", "check"), KINDS, ids=IDS)
def test_every_kind_reads_from_the_r2_copy_that_has_no_extension(
    tmp_path: Path, name: str, mime: str | None, data: bytes, check: Check
) -> None:
    with fake_r2() as r2:
        store = R2Storage(r2.settings())
        found = _upload_and_read(store, data, name, mime, tmp_path)
    check(found)


def test_an_excel_file_with_two_sheets_is_read_after_an_upload_and_in_the_child(
    tmp_path: Path,
) -> None:
    """The fault of the first real run: every upload ended `damaged`. Upload through the
    storage's own key, take the copy R2 hands out (named "raw"), and read it in a child as the
    runner does."""
    data = two_sheets()
    with fake_r2() as r2:
        store = R2Storage(r2.settings())
        key = raw_key(BRAIN, "ab" * 32)
        source = tmp_path / "fiyat.xlsx"
        source.write_bytes(data)
        store.put_file(key, source)
        assert isinstance(r2, FakeR2) and r2.objects[key] == data

        async def go() -> object:
            async with runner._copy_of(store, key) as copy:
                assert copy.path.suffix == ""
                return await read_in_child(
                    copy.path,
                    mime=SHEET,
                    name="fiyat.xlsx",
                    file_date=None,
                    limits=ReadLimits(timeout_seconds=60),
                    command=(
                        sys.executable,
                        "-I",
                        "-X",
                        "utf8",
                        "-m",
                        "record_service.reading.child",
                    ),
                )

        found = asyncio.run(go())
    assert isinstance(found, Reading), found
    assert found.state == "parsed", found.reason
    assert found.pages_count == 2
    assert "Örnek Sandalye" in found.text and "100" in found.text


def test_the_workbook_is_opened_from_a_file_in_read_only_mode_and_the_file_is_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """openpyxl gets an open file (so no name is checked), read from disk as it is used, in
    read-only streaming mode (so a large sheet is never a grid in memory), and the file is
    closed once the reading is done. A workbook with formulas is opened a second time for the
    saved values: both opens count."""
    import openpyxl

    calls: list[tuple[object, dict[str, object]]] = []
    real = openpyxl.load_workbook

    def spy(source: object, *args: object, **kwargs: object) -> Any:
        calls.append((source, kwargs))
        return real(source, *args, **kwargs)

    monkeypatch.setattr(openpyxl, "load_workbook", spy)
    path = tmp_path / "raw"
    path.write_bytes(two_sheets())  # its second sheet holds a formula
    assert read_file(path, mime=SHEET, name="fiyat.xlsx").state == "parsed"
    assert len(calls) == 2  # the rows, then the saved values of the formula
    for source, kwargs in calls:
        assert not isinstance(source, (bytes, bytearray, BytesIO, str, Path)), source
        assert kwargs.get("read_only") is True, kwargs
        assert getattr(source, "closed", False) is True
