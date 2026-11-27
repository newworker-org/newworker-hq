"""Which workers the runner asks the database to start after a file is read: the names come
from the card files, the database decides (tests_db/test_db_follow.py)."""

from pathlib import Path

from record_service.cards import followers
from record_service.settings import read_settings, repository_root

URL = {"RECORD_DATABASE_URL": "postgres://hq_record:x@localhost/hq"}


def write(folder: Path, name: str, text: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(text, encoding="utf-8")


def test_the_workers_whose_card_starts_on_the_event_in_name_order(tmp_path: Path) -> None:
    write(tmp_path, "sorter.yaml", "worker: sorter\nstarts_on: [record.parsed]\n")
    write(tmp_path, "reader.yaml", "worker: reader\nstarts_on:\n  - hand\n  - record.parsed\n")
    write(tmp_path, "planner.yaml", "worker: planner\nstarts_on: [schedule, hand]\n")
    write(tmp_path, "depth.yaml", "worker: depth\n")
    write(tmp_path, "notes.txt", "worker: notes\nstarts_on: [record.parsed]\n")
    found = followers(tmp_path)
    assert found.workers == ("reader", "sorter")
    assert found.problems == ()


def test_the_record_service_s_own_workers_never_follow(tmp_path: Path) -> None:
    write(tmp_path, "parser.yaml", "worker: parser\nstarts_on: [record.parsed]\n")
    write(tmp_path, "fetcher.yaml", "worker: fetcher\nstarts_on: [record.parsed]\n")
    assert followers(tmp_path).workers == ()


def test_a_card_that_cannot_be_read_starts_nothing_and_is_named(tmp_path: Path) -> None:
    write(tmp_path, "broken.yaml", "worker: broken\nstarts_on: [record.parsed\n")
    write(tmp_path, "list.yaml", "- worker: list\n")
    write(tmp_path, "other.yaml", "worker: someone-else\nstarts_on: [record.parsed]\n")
    write(tmp_path, "Bad.yaml", "worker: Bad\nstarts_on: [record.parsed]\n")
    write(tmp_path, "text.yaml", "worker: text\nstarts_on: record.parsed\n")
    (tmp_path / "bytes.yaml").write_bytes(b"worker: bytes\n\xff\xfe")
    found = followers(tmp_path)
    assert found.workers == ()
    assert [p.split(":")[0] for p in found.problems] == [
        "Bad.yaml",
        "broken.yaml",
        "bytes.yaml",
        "list.yaml",
        "other.yaml",
    ]


def test_a_card_cannot_run_code_when_it_is_read(tmp_path: Path) -> None:
    write(
        tmp_path,
        "odd.yaml",
        "worker: odd\nstarts_on: !!python/object/apply:os.system ['true']\n",
    )
    found = followers(tmp_path)
    assert found.workers == ()
    assert found.problems == ("odd.yaml: not read (ConstructorError)",)


def test_no_folder_means_no_follow_ups(tmp_path: Path) -> None:
    assert followers(None).workers == ()
    assert followers(tmp_path / "missing").workers == ()


def test_the_cards_are_the_checkout_s_workers_folder_unless_set() -> None:
    root = repository_root()
    assert root is not None
    assert read_settings(URL).workers_dir == (root / "workers").resolve()
    assert read_settings({**URL, "HQ_WORKERS_DIR": "/srv/cards"}).workers_dir == Path("/srv/cards")
    assert read_settings({**URL, "HQ_WORKERS_DIR": "cards"}).workers_dir == (root / "cards")
