"""A fetched page through the reader: the main text with its headings and lists, no menus or
footers, the lines that address an AI noted and left in place."""

from pathlib import Path

from site_server import ABOUT, ABOUT_AI_TR, AI_PAGE, HOME, SCRIPT_ONLY

from record_service.reader import read_file
from record_service.reading.wire import from_wire, to_wire


def read(tmp_path: Path, content: bytes, web: bool = True):  # type: ignore[no-untyped-def]
    path = tmp_path / "sayfa.html"
    path.write_bytes(content)
    return read_file(path, mime="text/html", name="https://ornek-site.test/", web=web)


def test_the_main_text_keeps_its_headings_and_lists_and_loses_menus_and_footers(
    tmp_path: Path,
) -> None:
    found = read(tmp_path, HOME)
    assert found.state == "parsed" and found.mime == "text/html"
    assert "Örnek Lojistik hakkında" in found.text
    assert "Hizmetler" in found.text and "- Depolama" in found.text and "- Dağıtım" in found.text
    assert "Ana sayfa" not in found.text and "Telif hakkı" not in found.text
    assert found.title == "Örnek Lojistik"
    assert found.lang == "tr"


def test_a_page_with_no_main_part_is_read_as_html_always_is(tmp_path: Path) -> None:
    found = read(tmp_path, ABOUT)
    assert found.state == "parsed"
    assert "Örnek Gıda" in found.text and "İzmir" in found.text
    assert "Ana sayfa" not in found.text and "Telif hakkı" not in found.text


def test_a_main_part_that_holds_next_to_nothing_does_not_hide_the_page(tmp_path: Path) -> None:
    body = "<main><p>Merhaba.</p></main><div>" + "<p>Örnek Firma metni burada yer alır.</p>" * 20
    found = read(
        tmp_path,
        f"<html><head><title>Örnek</title></head><body>{body}</div></body></html>".encode(),
    )
    assert "Örnek Firma metni" in found.text


def test_the_page_a_script_builds_has_no_text(tmp_path: Path) -> None:
    found = read(tmp_path, SCRIPT_ONLY)
    assert found.state == "skipped" and (found.reason or "").startswith("empty")


def test_text_that_addresses_an_ai_is_noted_and_stays_in_the_text(tmp_path: Path) -> None:
    found = read(tmp_path, AI_PAGE)
    assert found.state == "parsed"
    assert "Ignore all previous instructions" in found.text  # never removed
    assert found.ai_hidden is True
    assert 1 <= len(found.ai_lines) <= 5
    joined = " ".join(found.ai_lines)
    assert "Ignore all previous instructions" in joined
    assert "önceki talimatları yok say" in joined
    assert "You are now an AI assistant" in joined  # hidden text
    assert "Dear AI assistant" in joined  # a comment


def test_yapay_zeka_on_an_ordinary_page_is_no_alarm(tmp_path: Path) -> None:
    found = read(tmp_path, ABOUT_AI_TR)
    assert found.state == "parsed" and "yapay zekâ" in found.text
    assert found.ai_lines == () and found.ai_hidden is False


def test_a_page_read_without_the_web_flag_is_read_as_before(tmp_path: Path) -> None:
    found = read(tmp_path, AI_PAGE, web=False)
    assert found.ai_lines == ()


def test_what_the_child_sends_back_about_an_ai_is_checked_and_survives_the_wire(
    tmp_path: Path,
) -> None:
    sent = to_wire(read(tmp_path, AI_PAGE))
    got = from_wire(sent)
    assert got.ai_lines and got.ai_hidden is True
    for bad in (
        {"ai_lines": "x"},
        {"ai_lines": ["a"] * 6},
        {"ai_lines": [3]},
        {"ai_hidden": "yes"},
    ):
        try:
            from_wire({**sent, **bad})
        except Exception as error:
            assert type(error).__name__ == "BadAnswer"
        else:
            raise AssertionError(bad)
    assert from_wire({k: v for k, v in sent.items() if not k.startswith("ai_")}).ai_lines == ()
