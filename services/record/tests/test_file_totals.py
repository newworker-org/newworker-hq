"""The pure parts of the running totals of files (the database ones are in tests_db)."""

from record_service.file_totals import Stance, _deltas, folder_chain, level_of


def test_a_folder_and_every_one_above_it() -> None:
    assert folder_chain("") == [""]
    assert folder_chain("A") == ["A", ""]
    assert folder_chain("A/B/C") == ["A/B/C", "A/B", "A", ""]


def test_the_level_follows_the_contract() -> None:
    assert level_of("received", False, False) == "listed"
    assert level_of("needs_ocr", False, False) == "listed"
    assert level_of("failed", False, False) == "listed"
    assert level_of("skipped", False, False) == "listed"
    assert level_of("parsed", True, False) == "searchable"
    assert level_of("parsed", True, True) == "reading"
    assert level_of("read", True, False) == "read"
    assert level_of("failed", True, False) == "searchable"  # the Reader failed it; passages remain


def test_a_stance_adds_one_file_at_one_level() -> None:
    assert _deltas(Stance("A", 10, "listed", True), 1) == {
        "files": 1,
        "bytes": 10,
        "faults": 1,
        "listed": 1,
    }
    assert _deltas(Stance("A", 10, "read", False), -1)["read"] == -1
