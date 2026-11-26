"""The promises every read result must keep, whatever the file. Used by all reader tests."""

from record_service.reader import Limits, ReadResult

PAGE_GAP = "\n\n"


def check_result(found: ReadResult, limits: Limits | None = None) -> None:
    limits = limits or Limits()
    text = found.text

    # The text is exactly the pages, in order, joined by a blank line.
    assert text == PAGE_GAP.join(page.text for page in found.pages)
    assert [page.number for page in found.pages] == list(range(1, len(found.pages) + 1))
    for page in found.pages:
        assert text[page.start_char : page.end_char] == page.text

    # Every passage is an exact slice, inside one page, with a context line, under the cap.
    spans = {page.number: (page.start_char, page.end_char) for page in found.pages}
    for passage in found.passages:
        assert text[passage.start_char : passage.end_char] == passage.body
        assert passage.body == passage.body.strip() != ""
        page_start, page_end = spans[passage.page]
        assert page_start <= passage.start_char < passage.end_char <= page_end
        assert len(passage.body) <= limits.cap_chars
        assert passage.context
        assert "\n" not in passage.context

    # No overlaps, in order. No gaps: what lies between two passages is white space only.
    at = 0
    for passage in found.passages:
        assert passage.start_char >= at
        assert text[at : passage.start_char].strip() == ""
        at = passage.end_char
    assert text[at:].strip() == ""

    if found.state == "skipped":
        assert found.reason
        assert text == "" and found.passages == () and found.cut == ()
    # A note on what was left out is one plain line.
    assert all(note.strip() and "\n" not in note for note in found.cut)
    if found.state == "parsed":
        assert found.reason is None and found.title
        assert text.strip()
        assert len(found.slow_pages) < found.pages_count
    if found.state == "needs_slow_reader":
        assert found.reason and len(found.slow_pages) == found.pages_count
