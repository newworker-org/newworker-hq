"""The child process that reads one file: the kill timer, the memory cap, a crash, a bad
answer, the network and the environment it gets, and that nothing it starts outlives the read.
No database."""

import ast
import asyncio
import json
import os
import platform
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import pytest
from office_builder import build_docx, build_xlsx, sheet_xml, w_para
from pdf_builder import Line, build_pdf

from record_service.reader import read_file
from record_service.reading import isolate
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


# Nothing the child starts outlives the read.

linux_only = pytest.mark.skipif(not LINUX, reason="the filter and the subreaper are Linux only")


def alive(pid: int) -> bool:
    """Running, not ended: an ended process waiting to be reaped (Z) counts as gone."""
    try:
        with open(f"/proc/{pid}/stat", "rb") as file:
            stat = file.read()
    except OSError:
        return False
    return stat[stat.rfind(b")") + 2 :].split()[0] != b"Z"


def wait_until_gone(pid: int, seconds: float = 5.0) -> bool:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if not alive(pid):
            return True
        time.sleep(0.05)
    return False


def kill_quietly(pid: int) -> None:
    try:
        os.kill(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


@linux_only
def test_the_child_cannot_start_a_process_or_a_program_or_open_a_socket(note: Path) -> None:
    found = read(note, fake("tries"))
    assert isinstance(found, Reading), found
    assert found.title == ("fork=refused program=refused spawn=refused socket=refused thread=open")


@linux_only
@pytest.mark.parametrize("kind", ["pdf", "docx", "xlsx"])
def test_the_real_reader_works_under_the_filter(tmp_path: Path, kind: str) -> None:
    line = "Örnek A.Ş. 2026 yılında İzmir'de yeni bir depo açtı."
    data = {
        "pdf": lambda: build_pdf([[Line(line)]]),
        "docx": lambda: build_docx(w_para(line)),
        "xlsx": lambda: build_xlsx([("Sayfa1", sheet_xml([[line]]))]),
    }[kind]()
    path = tmp_path / f"örnek.{kind}"
    path.write_bytes(data)
    found = read(path)
    direct = read_file(path, name=path.name)
    assert isinstance(found, Reading), found
    assert found.state == direct.state == "parsed"
    assert found.text == direct.text
    assert line in found.text


@linux_only
@pytest.mark.parametrize("which", ["escapes", "escapes_and_hangs"])
def test_a_process_that_left_the_child_s_session_is_killed_after_the_read(
    tmp_path: Path, note: Path, which: str
) -> None:
    """As on a system without the filter: the child starts a grandchild that calls setsid,
    so the process group kill misses it. The runner, a subreaper, finds it and kills it."""
    marker = tmp_path / "marker.txt"
    limits = ReadLimits(timeout_seconds=3)
    try:
        found = read(note, fake(which), limits=limits, name=str(marker))
        grandchild = int(marker.read_text())
        assert not alive(grandchild)
    finally:
        if marker.exists() and marker.read_text():
            kill_quietly(int(marker.read_text()))
    if which == "escapes":
        assert isinstance(found, Reading), found
    else:
        assert isinstance(found, Failure)
        assert found.reason.startswith("reading took longer than 3 seconds")


@linux_only
def test_the_child_dies_with_the_runner(tmp_path: Path, note: Path) -> None:
    """A runner killed by SIGKILL runs no clean-up of its own. The child still goes."""
    marker = tmp_path / "pid.txt"
    runner = (
        "import asyncio, sys\n"
        "from pathlib import Path\n"
        "from record_service.reading.isolate import read_in_child\n"
        "from record_service.settings import ReadLimits\n"
        "asyncio.run(read_in_child(Path(sys.argv[1]), mime=None, name=sys.argv[2],"
        " file_date=None, limits=ReadLimits(timeout_seconds=600),"
        " command=(sys.executable, '-I', '-X', 'utf8', sys.argv[3], 'pid')))\n"
    )
    process = subprocess.Popen(
        [sys.executable, "-I", "-c", runner, str(note), str(marker), str(FAKE)],
        stdin=subprocess.DEVNULL,
        env={"TMPDIR": str(tmp_path)},  # the killed runner's reading folder is left in here
    )
    child = 0
    try:
        for _ in range(400):
            if marker.exists() and marker.read_text():
                break
            time.sleep(0.05)
        child = int(marker.read_text())
        assert alive(child)
        process.kill()
        process.wait()
        assert wait_until_gone(child)
    finally:
        process.kill()
        process.wait()
        if child:
            kill_quietly(child)


@linux_only
def test_the_sweep_leaves_a_read_that_is_still_going_alone(tmp_path: Path, note: Path) -> None:
    marker = tmp_path / "pid.txt"

    async def go() -> tuple[Reading | Failure, Reading | Failure]:
        slow = asyncio.create_task(
            read_in_child(
                note,
                mime=None,
                name=str(marker),
                file_date=None,
                limits=ReadLimits(timeout_seconds=4),
                command=fake("pid"),
            )
        )
        for _ in range(400):
            if marker.exists() and marker.read_text():
                break
            await asyncio.sleep(0.05)
        quick = await read_in_child(
            note, mime=None, name=note.name, file_date=None, limits=ReadLimits()
        )
        return await slow, quick

    slow, quick = asyncio.run(go())
    assert isinstance(quick, Reading)
    assert isinstance(slow, Failure)
    assert slow.reason.startswith("reading took longer than 4 seconds"), slow.reason


def test_an_answer_larger_than_the_cap_is_refused_before_it_is_read(
    note: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(isolate, "ANSWER_MAX", 500_000)
    found = read(note, fake("huge"))
    assert isinstance(found, Failure)
    assert found.reason.startswith("the reader's answer is too large")


@linux_only
def test_the_child_cannot_write_an_answer_larger_than_the_cap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "örnek-uzun.txt"
    path.write_text("Örnek satır, uzun bir metin.\n" * 2000, encoding="utf-8")
    monkeypatch.setattr(isolate, "ANSWER_MAX", 20_000)
    found = read(path)
    assert isinstance(found, Failure)
    assert found.reason.startswith("the reader's answer was larger than the cap")


@pytest.mark.skipif(not hasattr(os, "getuid") or os.getuid() != 0, reason="needs root to chown")
def test_a_stale_folder_of_another_user_is_left_alone(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    theirs = tmp_path / "hq-read-baskasinin"
    theirs.mkdir()
    stale = time.time() - 3600
    os.utime(theirs, (stale, stale))
    os.chown(theirs, 65534, 65534)
    assert isolate.clear_stale_folders(older_than_seconds=600) == 0
    assert theirs.exists()


def test_folders_a_killed_runner_left_behind_are_removed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    old = tmp_path / "hq-read-eski"
    new = tmp_path / "hq-read-yeni"
    other = tmp_path / "baska-eski"
    for folder in (old, new, other):
        folder.mkdir()
        (folder / "answer.json").write_text("{}", encoding="utf-8")
    stale = time.time() - 3600
    for folder in (old, other):
        os.utime(folder, (stale, stale))
    assert isolate.clear_stale_folders(older_than_seconds=600) == 1
    assert not old.exists()
    assert new.exists() and other.exists()


# Each rule of the filter, one by one (x86_64: the numbers in the probes are x86_64's).

x86_64_only = pytest.mark.skipif(
    not LINUX or platform.machine().lower() != "x86_64", reason="the probes use x86_64 numbers"
)

REFUSED = {
    "execve": "EPERM",
    "clone3": "ENOSYS",
    "ptrace": "EPERM",
    "process_vm_readv": "EPERM",
    "process_vm_writev": "EPERM",
    "io_uring_setup": "EPERM",
    "io_uring_enter": "EPERM",
    "io_uring_register": "EPERM",
    "pidfd_open": "EPERM",
    "pidfd_getfd": "EPERM",
    "socket": "EPERM",
    "connect": "EPERM",
    "kill_runner": "EPERM",
    "kill_self": "ok",
    "tgkill_runner": "EPERM",
    "prctl_pdeathsig": "EPERM",
    "ioctl_tcgets": "ENOTTY",
    "ioctl_other": "EPERM",
    "memfd_create": "EPERM",
}


@pytest.fixture(scope="module")
def probed(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    folder = tmp_path_factory.mktemp("probes")
    path = folder / "örnek.txt"
    path.write_text("Örnek A.Ş. yeni bir depo açtı.\n", encoding="utf-8")
    marker = folder / "seen.json"
    found = read(path, fake("probes"), name=str(marker))
    assert isinstance(found, Reading), found
    assert found.state == "parsed"
    seen: dict[str, Any] = json.loads(marker.read_text(encoding="utf-8"))
    return seen


@x86_64_only
@pytest.mark.parametrize("call", sorted(REFUSED))
def test_each_rule_of_the_filter_holds(probed: dict[str, Any], call: str) -> None:
    assert probed["calls"][call] == REFUSED[call]


@x86_64_only
def test_the_child_holds_no_capability_and_cannot_gain_one(probed: dict[str, Any]) -> None:
    status = probed["status"]
    for name in ("CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"):
        assert int(status[name], 16) == 0, name
    assert status["NoNewPrivs"] == "1"
    assert status["Seccomp"] == "2"


@x86_64_only
@pytest.mark.parametrize("which", ["old_abi", "x32"])
def test_a_call_through_another_abi_kills_the_child(note: Path, which: str) -> None:
    found = read(note, fake(which))
    assert isinstance(found, Failure)
    assert found.reason == "the reader crashed (SIGSYS)"


@linux_only
def test_a_child_that_cannot_be_closed_off_does_not_read(note: Path) -> None:
    found = read(note, fake("unconfined"))
    assert isinstance(found, Failure)
    assert found.reason == isolate.NOT_CLOSED_OFF
    assert "could not be closed off" in found.detail


@linux_only
def test_the_child_holds_none_of_the_runner_s_files(tmp_path: Path, note: Path) -> None:
    """Even a file the runner left open to be passed on, and a connection it holds."""
    marker = tmp_path / "fds.json"
    left, right = socket.socketpair()
    keep_open = os.open(note, os.O_RDONLY)
    os.set_inheritable(keep_open, True)
    left.set_inheritable(True)
    try:
        found = read(note, fake("fds"), name=str(marker))
    finally:
        os.close(keep_open)
        left.close()
        right.close()
    assert isinstance(found, Reading), found
    seen = json.loads(marker.read_text(encoding="utf-8"))
    assert sorted(seen) == ["0", "1", "2"]
    assert seen["0"] == seen["1"] == "/dev/null"
    assert seen["2"].endswith("/stderr.txt")
