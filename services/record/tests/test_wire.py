"""The runner believes nothing the child says until every field is checked."""

import copy
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from record_service.reader import read_file
from record_service.reading.wire import BadAnswer, from_wire, to_wire


@pytest.fixture
def good(tmp_path: Path) -> dict[str, Any]:
    path = tmp_path / "örnek.md"
    path.write_text("# Örnek Başlık\n\nÖrnek A.Ş. büyüdü.\n\nİkinci paragraf.\n", encoding="utf-8")
    return to_wire(read_file(path, file_date=date(2026, 3, 1)))


def test_a_good_answer_comes_through_whole(good: dict[str, Any]) -> None:
    reading = from_wire(good)
    assert reading.state == "parsed"
    assert reading.doc_date == date(2026, 3, 1)
    assert reading.doc_date_basis == "file"
    assert reading.title == "Örnek Başlık"
    for passage, (page, start, end, context, _, _) in zip(
        reading.passages, good["passages"], strict=True
    ):
        assert (passage.page, passage.start_char, passage.end_char) == (page, start, end)
        assert passage.context == context
        assert reading.body(passage) == good["text"][start:end]


def change(good: dict[str, Any], **fields: Any) -> dict[str, Any]:
    answer = copy.deepcopy(good)
    answer.update(fields)
    return answer


@pytest.mark.parametrize(
    ("fields", "words"),
    [
        ({"state": "sorted"}, "the state"),
        ({"lang": "de"}, "the language"),
        ({"doc_date_basis": "guessed"}, "the date basis"),
        ({"doc_date": "2026-13-40"}, "not a date"),
        ({"doc_date": None}, "do not agree"),
        ({"text": 7}, "the text is not text"),
        ({"text": "Örnek\x00metin"}, "zero sign"),
        ({"passages": "none"}, "not a list"),
        ({"passages": [[1, 0, 5]]}, "six values"),
        ({"passages": [[1, 0, 5, "x"]]}, "six values"),
        ({"passages": [[0, 0, 5, "x", None, 0]]}, "page"),
        ({"passages": [[1, 5, 5, "x", None, 0]]}, "outside the text"),
        ({"passages": [[1, -1, 5, "x", None, 0]]}, "start"),
        ({"passages": [[1, 0, 10**9, "x", None, 0]]}, "outside the text"),
        ({"passages": [[1, 0, 5, "x" * 3000, None, 0]]}, "longer than"),
        ({"passages": [[1, True, 5, "x", None, 0]]}, "start"),
        # the last page is a later page; the place on the page is a whole number from 0
        ({"passages": [[2, 0, 5, "x", 2, 0]]}, "not after"),
        ({"passages": [[2, 0, 5, "x", 1, 0]]}, "not after"),
        ({"passages": [[2, 0, 5, "x", 0, 0]]}, "last page"),
        ({"passages": [[2, 0, 5, "x", 2.5, 0]]}, "last page"),
        ({"passages": [[2, 0, 5, "x", True, 0]]}, "last page"),
        ({"passages": [[1, 0, 5, "x", None, -1]]}, "place on its page"),
        ({"passages": [[1, 0, 5, "x", None, 1.5]]}, "place on its page"),
        ({"passages": [[1, 0, 5, "x", None, None]]}, "no place"),
        ({"passages": [[1, 0, 5, "x", None, "0"]]}, "place on its page"),
        ({"passages": [[None, 0, 5, "x", 3, None]]}, "no page has"),
        ({"passages": [[None, 0, 5, "x", None, 0]]}, "no page has"),
        ({"passages": []}, "no passages"),
        ({"reason": "Örnek"}, "no reason"),
        ({"sha256": "ABC"}, "SHA-256"),
        ({"pages_count": -1}, "page count"),
        ({"slow_pages": [0]}, "page to recognise"),
        ({"cut": "x"}, "not lists"),
        ({"mime": ""}, "empty"),
    ],
)
def test_a_bad_field_is_refused(good: dict[str, Any], fields: dict[str, Any], words: str) -> None:
    with pytest.raises(BadAnswer, match=words):
        from_wire(change(good, **fields))


def test_not_an_object_is_refused() -> None:
    with pytest.raises(BadAnswer):
        from_wire([1, 2, 3])


def test_a_long_title_is_kept_to_500_characters(good: dict[str, Any]) -> None:
    assert len(from_wire(change(good, title="Ö" * 900)).title or "") == 500


def test_a_skipped_answer_has_its_reason(tmp_path: Path) -> None:
    empty = tmp_path / "boş.txt"
    empty.write_bytes(b"")
    reading = from_wire(to_wire(read_file(empty)))
    assert reading.state == "skipped"
    assert reading.reason == "empty: the file has no content"
    assert reading.passages == ()


def test_a_passage_may_name_its_last_page_and_its_place(good: dict[str, Any]) -> None:
    answer = change(good, passages=[[2, 0, 5, "x", 3, 17], [None, 5, 9, "y", None, None]])
    reading = from_wire(answer)
    first, second = reading.passages
    assert (first.page, first.page_last, first.page_char) == (2, 3, 17)
    assert (second.page, second.page_last, second.page_char) == (None, None, None)
