"""The view of a file for the Dosyalar screen: Word, Excel, CSV and PowerPoint."""

import json
from pathlib import Path

import pytest
from office_builder import Slide, build_docx, build_pptx, build_xlsx, sheet_xml, w_heading, w_para
from office_builder import w_table as table

from record_service.reader import ReadResult, read_file
from record_service.reader.view import VIEW_ROWS_MAX, clean_html
from record_service.reading.wire import from_wire, to_wire

pytestmark = pytest.mark.usefixtures("no_network")


def read(tmp_path: Path, name: str, data: bytes) -> ReadResult:
    path = tmp_path / name
    path.write_bytes(data)
    return read_file(path)


def test_the_allow_list_strips_what_is_not_allowed() -> None:
    dirty = (
        '<p onclick="steal()" style="color:red">Merhaba <script>alert(1)</script>'
        '<a href="javascript:x()">bağlantı</a><style>p{}</style></p>'
        '<table><tr><td colspan="2" onclick="x" class="a">hücre</td>'
        '<td colspan="x">b</td></tr></table>'
        '<img src="https://example.com/x.png"><img src="data:image/png;base64,iVBORw0KGgo=">'
        '<img src="data:text/html;base64,AAAA"><iframe src="x">içerik</iframe>'
        "<!-- gizli --><div><strong>kalın</strong> <em>eğik</em><br></div>"
    )
    clean = clean_html(dirty)
    for bad in ("script", "alert", "onclick", "style", "href", "javascript", "iframe", "gizli"):
        assert bad not in clean
    assert "<p>Merhaba bağlantı</p>" in clean
    assert '<td colspan="2">hücre</td><td>b</td>' in clean
    assert clean.count("<img") == 1 and 'src="data:image/png;base64,iVBORw0KGgo="' in clean
    assert "<strong>kalın</strong>" in clean and "<br>" in clean and "<div" not in clean


def test_unclosed_and_stray_tags_are_balanced() -> None:
    assert (
        clean_html("<ul><li>bir<li>iki</p></ul><em>x")
        == "<ul><li>bir<li>iki</li></li></ul><em>x</em>"
    )
    assert clean_html("a &lt;b&gt; & c") == "a &lt;b&gt; &amp; c"


def test_word_gives_html(tmp_path: Path) -> None:
    body = w_heading("Örnek başlık") + w_para("Örnek paragraf.") + table([["a", "b"], ["c", "d"]])
    found = read(tmp_path, "belge.docx", build_docx(body))
    assert found.state == "parsed" and found.view is not None
    ext, html = found.view
    assert ext == "html"
    assert "<h1>Örnek başlık</h1>" in html and "<p>Örnek paragraf.</p>" in html
    assert "<table>" in html and "<td><p>a</p></td>" in html


def test_excel_gives_a_grid_per_sheet(tmp_path: Path) -> None:
    sheets = [
        ("Ocak", sheet_xml([["Ad", "Tutar"], ["Örnek", 12.5]])),
        ("Şubat", sheet_xml([["x"]])),
    ]
    found = read(tmp_path, "tablo.xlsx", build_xlsx(sheets))
    assert found.view is not None and found.view[0] == "json"
    view = json.loads(found.view[1])
    assert view["kind"] == "grid"
    assert [s["name"] for s in view["sheets"]] == ["Ocak", "Şubat"]
    assert view["sheets"][0]["rows"] == [["Ad", "Tutar"], ["Örnek", "12.5"]]
    assert view["sheets"][0]["cut"] is False


def test_a_grid_is_cut_at_2000_rows_and_100_columns(tmp_path: Path) -> None:
    lines = ["a;b"] + [f"{n};x" for n in range(VIEW_ROWS_MAX + 5)]
    found = read(tmp_path, "uzun.csv", "\n".join(lines).encode())
    assert found.view is not None
    sheet = json.loads(found.view[1])["sheets"][0]
    assert len(sheet["rows"]) == VIEW_ROWS_MAX and sheet["cut"] is True
    assert sheet["rows"][0] == ["a", "b"]

    wide = ",".join(str(n) for n in range(130)) + "\n" + ",".join("y" * 1 for _ in range(130))
    sheet = json.loads((read(tmp_path, "genis.csv", wide.encode()).view or ("", "{}"))[1])[
        "sheets"
    ][0]
    assert len(sheet["rows"][0]) == 100 and sheet["cut"] is True


def test_exactly_2000_rows_is_not_cut(tmp_path: Path) -> None:
    lines = ["a;b"] + [f"{n};x" for n in range(VIEW_ROWS_MAX - 1)]
    found = read(tmp_path, "tam.csv", "\n".join(lines).encode())
    assert found.view is not None
    sheet = json.loads(found.view[1])["sheets"][0]
    assert len(sheet["rows"]) == VIEW_ROWS_MAX and sheet["cut"] is False


def test_excel_is_cut_too(tmp_path: Path) -> None:
    rows = [[f"r{n}", "x"] for n in range(VIEW_ROWS_MAX + 3)]
    found = read(tmp_path, "cok.xlsx", build_xlsx([("S", sheet_xml(rows))]))
    assert found.view is not None
    sheet = json.loads(found.view[1])["sheets"][0]
    assert len(sheet["rows"]) == VIEW_ROWS_MAX and sheet["cut"] is True


def test_powerpoint_gives_slide_texts(tmp_path: Path) -> None:
    deck = [Slide("Başlık", ("Birinci satır",), notes=("not",)), Slide("İkinci")]
    found = read(tmp_path, "sunu.pptx", build_pptx(deck))
    assert found.view is not None and found.view[0] == "json"
    view = json.loads(found.view[1])
    assert view["kind"] == "slides"
    assert [s["n"] for s in view["slides"]] == [1, 2]
    assert view["slides"][0]["text"] == "Başlık\nBirinci satır"  # the notes are not in it


def test_a_file_with_no_view_kind_has_none(tmp_path: Path) -> None:
    assert read(tmp_path, "not.txt", "Örnek metin.\n".encode()).view is None


def test_a_view_that_fails_does_not_fail_the_reading(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from record_service.reader import core

    def broken(path: Path) -> str:
        raise RuntimeError("no")

    monkeypatch.setattr(core, "view_markup", broken)
    found = read(tmp_path, "belge.docx", build_docx(w_para("Örnek paragraf.")))
    assert found.state == "parsed" and found.view is None
    assert found.view_why == "RuntimeError"


def test_the_view_travels_on_the_wire(tmp_path: Path) -> None:
    found = read(tmp_path, "belge.docx", build_docx(w_para("Örnek paragraf.")))
    back = from_wire(json.loads(json.dumps(to_wire(found), ensure_ascii=False)))
    assert back.view == found.view
