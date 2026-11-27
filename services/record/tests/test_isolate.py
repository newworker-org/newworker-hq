"""The child process that reads one file: the kill timer, the memory cap, a crash, a bad
answer, the network and the environment it gets. No database."""

import ast
import asyncio
import os
import sys
import time
from pathlib import Path

import pytest

from record_service.reader import read_file
from record_service.reading.isolate import CHILD, Failure, read_in_child
from record_service.reading.wire import Reading
from record_service.settings import ReadLimits

FAKE = Path(__file__).resolve().parent / "fake_child.py"
LINUX = sys.platform.startswith("linux")


def fake(which: str) -> tuple[str, ...]:
    return (sys.executable, "-I", "-X", "utf8", str(FAKE), which)


@pytest.fixture
def note(tmp_path: Path) -> Path:
    path = tmp_path / "örnek-not.txt"
    path.write_text(
        "Örnek Rapor\n\nÖrnek A.Ş. 2026 yılında İzmir'de yeni bir depo açtı. "
        "Depo kırk kişiye iş verdi.\n\nİkinci paragraf: satışlar arttı.\n",
        encoding="utf-8",
    )
    return path


def read(
    path: Path,
    command: tuple[str, ...] = CHILD,
    limits: ReadLimits | None = None,
    name: str | None = None,
) -> Reading | Failure:
    return asyncio.run(
        read_in_child(
            path,
            mime=None,
            name=name or path.name,
            file_date=None,
            limits=limits or ReadLimits(),
            command=command,
        )
    )


def test_a_file_read_in_the_child_gives_what_the_reader_gives_in_process(note: Path) -> None:
    found = read(note)
    direct = read_file(note, name=note.name)
    assert isinstance(found, Reading)
    assert found.state == direct.state == "parsed"
    assert found.text == direct.text
    assert found.title == direct.title
    assert found.sha256 == direct.sha256
    assert [(p.page, p.start_char, p.end_char, p.context) for p in found.passages] == [
        (p.page, p.start_char, p.end_char, p.context) for p in direct.passages
    ]
    assert [found.body(p) for p in found.passages] == [p.body for p in direct.passages]


def test_the_kill_timer_stops_a_reader_that_hangs(note: Path) -> None:
    started = time.monotonic()
    found = read(note, fake("sleeps"), ReadLimits(timeout_seconds=1))
    assert time.monotonic() - started < 10
    assert isinstance(found, Failure)
    assert found.reason == "reading took longer than 1 second, so it was stopped"


@pytest.mark.skipif(not LINUX, reason="RLIMIT_AS is enforced on Linux only")
def test_the_memory_cap_stops_a_reader_that_eats_memory(note: Path) -> None:
    started = time.monotonic()
    found = read(note, fake("eats_memory"), ReadLimits(memory_bytes=300 * 1024**2))
    assert time.monotonic() - started < 30
    assert isinstance(found, Failure)
    assert found.reason == "reading needed more memory than the cap of 300 MB"


@pytest.mark.skipif(not LINUX, reason="RLIMIT_AS is enforced on Linux only")
def test_the_real_reader_meets_the_cap_and_says_so(tmp_path: Path) -> None:
    # 44 MB of text needs far more than 200 MB to read. The reader catches MemoryError
    # itself and says why; if the error comes outside its reach, the child says it.
    big = tmp_path / "örnek-büyük.txt"
    big.write_text("Örnek satır bir iki üç dört beş.\n" * 1_200_000, encoding="utf-8")
    found = read(big, limits=ReadLimits(memory_bytes=200 * 1024**2))
    if isinstance(found, Reading):
        assert found.state == "skipped"
        assert found.reason is not None and "memory" in found.reason
    else:
        assert "memory" in found.reason


def test_a_crash_is_a_plain_reason(note: Path) -> None:
    found = read(note, fake("aborts"))
    assert isinstance(found, Failure)
    assert found.reason == "the reader crashed (SIGABRT)"


def test_an_error_nobody_caught_is_a_plain_reason_and_its_words_go_to_the_log_only(
    note: Path,
) -> None:
    found = read(note, fake("raises"))
    assert isinstance(found, Failure)
    assert found.reason == "the reader stopped with an error (exit code 1)"
    assert "RuntimeError" in found.detail


def test_an_answer_that_does_not_check_out_is_refused(note: Path) -> None:
    found = read(note, fake("lies"))
    assert isinstance(found, Failure)
    assert found.reason == (
        "the reader's answer did not check out: a passage's offsets fall outside the text"
    )


def test_the_child_gets_no_environment_and_no_network(
    note: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RECORD_DATABASE_URL", "postgres://hq_record:ornek@localhost:1/hq")
    found = read(note, fake("tells"))
    assert isinstance(found, Reading)
    assert found.title is not None
    env_part, net_part = found.title.removeprefix("env=").split(" net=")
    assert net_part == "refused"
    # Python itself may set LC_CTYPE when it starts. Nothing of the runner's gets through.
    assert set(ast.literal_eval(env_part)) <= {"LC_CTYPE"}


def test_cancelling_the_read_kills_the_child(tmp_path: Path, note: Path) -> None:
    marker = tmp_path / "pid.txt"

    async def go() -> int:
        job = asyncio.create_task(
            read_in_child(
                note,
                mime=None,
                name=str(marker),
                file_date=None,
                limits=ReadLimits(),
                command=fake("pid"),
            )
        )
        for _ in range(400):
            if marker.exists() and marker.read_text():
                break
            await asyncio.sleep(0.05)
        job.cancel()
        with pytest.raises(asyncio.CancelledError):
            await job
        return int(marker.read_text())

    child = asyncio.run(go())
    with pytest.raises(ProcessLookupError):
        os.kill(child, 0)


def test_a_missing_file_is_the_reader_s_own_skip(tmp_path: Path) -> None:
    found = read(tmp_path / "yok.txt")
    assert isinstance(found, Reading)
    assert found.state == "skipped"
    assert found.reason is not None
