"""The child process that reads one file: the kill timer, the memory cap, a crash, a bad
answer, the network and the environment it gets, and that nothing it starts outlives the read.
No database."""

import ast
import asyncio
import json
import os
import platform
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Literal

import pytest
from office_builder import build_docx, build_xlsx, sheet_xml, w_para
from pdf_builder import Line, build_pdf

from record_service.reader import read_file
from record_service.reading import confine, isolate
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
    pages: tuple[int, int] | None = None,
    user: tuple[int, int] | None | Literal["auto"] = None,
) -> Reading | Failure:
    """Most tests here are about the child's filter and limits, so the child reads as the
    runner's own user, as on a laptop. Reading as another user: the tests at the end of this
    file, and tests/test_secrets.py."""
    return asyncio.run(
        read_in_child(
            path,
            mime=None,
            name=name or path.name,
            file_date=None,
            limits=limits or ReadLimits(),
            command=command,
            user=user,
            pages=pages,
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


def said_pid(folder: Path) -> int:
    """The pid the "pid" reader said on stderr, in a reading folder under `folder`. 0 when
    none has said it yet."""
    for errors in folder.glob("hq-read-*/stderr.txt"):
        for row in errors.read_text(encoding="utf-8", errors="replace").splitlines():
            if row.startswith("pid="):
                return int(row.removeprefix("pid="))
    return 0


async def wait_for_pid(folder: Path) -> int:
    for _ in range(400):
        if found := said_pid(folder):
            return found
        await asyncio.sleep(0.05)
    raise AssertionError("the reader never said its pid")


def test_cancelling_the_read_kills_the_child(
    tmp_path: Path, note: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))

    async def go() -> int:
        job = asyncio.create_task(
            read_in_child(
                note,
                mime=None,
                name=note.name,
                file_date=None,
                limits=ReadLimits(),
                command=fake("pid"),
            )
        )
        found = await wait_for_pid(tmp_path)
        job.cancel()
        with pytest.raises(asyncio.CancelledError):
            await job
        return found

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
        [sys.executable, "-I", "-c", runner, str(note), note.name, str(FAKE)],
        stdin=subprocess.DEVNULL,
        env={"TMPDIR": str(tmp_path)},  # the killed runner's reading folder is left in here
    )
    child = 0
    try:
        for _ in range(400):
            if child := said_pid(tmp_path):
                break
            time.sleep(0.05)
        assert child and alive(child)
        process.kill()
        process.wait()
        assert wait_until_gone(child)
    finally:
        process.kill()
        process.wait()
        if child:
            kill_quietly(child)


@linux_only
def test_the_sweep_leaves_a_read_that_is_still_going_alone(
    tmp_path: Path, note: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))

    async def go() -> tuple[Reading | Failure, Reading | Failure]:
        slow = asyncio.create_task(
            read_in_child(
                note,
                mime=None,
                name=note.name,
                file_date=None,
                limits=ReadLimits(timeout_seconds=4),
                command=fake("pid"),
            )
        )
        await wait_for_pid(tmp_path)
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


@pytest.mark.skipif(not hasattr(os, "getuid"), reason="folders have no owner here")
def test_a_stale_folder_of_another_user_is_left_alone(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    theirs = tmp_path / "hq-read-baskasinin"
    theirs.mkdir()
    stale = time.time() - 3600
    os.utime(theirs, (stale, stale))
    if os.getuid() == 0:
        os.chown(theirs, 65534, 65534)
    else:
        # A plain user (as on CI) cannot give a folder away, so the runner is another user here.
        mine = os.getuid()
        monkeypatch.setattr(os, "getuid", lambda: mine + 1)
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

# Writing, making, moving or removing a file outside the reading folder: each one refused.
WRITES = {
    "openat_write": "EPERM",
    "openat_create": "EPERM",
    "openat_readwrite": "EPERM",
    "openat_truncate": "EPERM",
    "openat_append": "EPERM",
    "openat_tmpfile": "EPERM",
    "openat_tmpfile_alone": "EPERM",
    "openat_read": "ok",
    "open": "EPERM",
    "creat": "EPERM",
    "openat2": "EPERM",
    "rename": "EPERM",
    "renameat": "EPERM",
    "renameat2": "EPERM",
    "unlink": "EPERM",
    "unlinkat": "EPERM",
    "rmdir": "EPERM",
    "mkdir": "EPERM",
    "mkdirat": "EPERM",
    "link": "EPERM",
    "linkat": "EPERM",
    "symlink": "EPERM",
    "symlinkat": "EPERM",
    "chmod": "EPERM",
    "fchmodat": "EPERM",
    "truncate": "EPERM",
    "mknod": "EPERM",
}
# fcntl: only the commands a read uses. Nothing that names an owner, a signal, a lock, a
# lease or a watch.
FCNTLS = {
    "fcntl_dupfd": "ok",
    "fcntl_getfd": "ok",
    "fcntl_setfd": "ok",
    "fcntl_getfl": "ok",
    "fcntl_dupfd_cloexec": "ok",
    "fcntl_setfl": "EPERM",
    "fcntl_getlk": "EPERM",
    "fcntl_setlk": "EPERM",
    "fcntl_setlkw": "EPERM",
    "fcntl_ofd_getlk": "EPERM",
    "fcntl_ofd_setlk": "EPERM",
    "fcntl_ofd_setlkw": "EPERM",
    "fcntl_setown": "EPERM",
    "fcntl_getown": "EPERM",
    "fcntl_setown_ex": "EPERM",
    "fcntl_getown_ex": "EPERM",
    "fcntl_setsig": "EPERM",
    "fcntl_getsig": "EPERM",
    "fcntl_notify": "EPERM",
    "fcntl_setlease": "EPERM",
    "fcntl_getlease": "EPERM",
    "fcntl_setpipe_sz": "EPERM",
    "fcntl_getpipe_sz": "EPERM",
    "fcntl_add_seals": "EPERM",
    "fcntl_get_seals": "EPERM",
}
EXISTING = "Örnek: a file the child may read and must not change.\n"


@pytest.fixture(scope="module")
def probed(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    folder = tmp_path_factory.mktemp("probes")
    path = folder / "örnek.txt"
    path.write_text("Örnek A.Ş. yeni bir depo açtı.\n", encoding="utf-8")
    (folder / "örnek-var.txt").write_text(EXISTING, encoding="utf-8")
    (folder / "örnek-klasör").mkdir()
    found = read(path, fake("probes"))
    assert isinstance(found, Reading), found
    assert found.state == "parsed"
    runner, calls, status = (json.loads(note) for note in found.cut)
    after = sorted(p.name for p in folder.iterdir())
    return {"runner": runner, "calls": calls, "status": status, "folder": after}


@x86_64_only
@pytest.mark.parametrize("call", sorted(REFUSED))
def test_each_rule_of_the_filter_holds(probed: dict[str, Any], call: str) -> None:
    assert probed["calls"][call] == REFUSED[call]


@x86_64_only
def test_the_probes_aim_at_the_runner(probed: dict[str, Any]) -> None:
    assert probed["runner"] == os.getpid()


@x86_64_only
@pytest.mark.parametrize("call", sorted(WRITES))
def test_the_child_cannot_write_a_file(probed: dict[str, Any], call: str) -> None:
    assert probed["calls"][call] == WRITES[call]


@x86_64_only
@pytest.mark.parametrize("command", sorted(FCNTLS))
def test_fcntl_takes_only_the_commands_a_read_uses(probed: dict[str, Any], command: str) -> None:
    assert probed["calls"][command] == FCNTLS[command]


@linux_only
def test_the_child_cannot_have_the_kernel_kill_another_process(tmp_path: Path, note: Path) -> None:
    """Round 4 of the review: F_SETOWN names another process, F_SETSIG picks SIGKILL, and
    F_NOTIFY on a folder or F_SETLEASE on a file makes the kernel send it. The target is a
    sleep of the test's own. The runner runs in a process of its own, so its sweep cannot
    reap the sleep. While the child waits, the test makes files in the folder and opens the
    file for writing."""
    runner = (
        "import asyncio, sys\n"
        "from pathlib import Path\n"
        "from record_service.reading.isolate import read_in_child\n"
        "from record_service.settings import ReadLimits\n"
        "found = asyncio.run(read_in_child(Path(sys.argv[1]), mime=None, name=sys.argv[2],"
        " file_date=None, limits=ReadLimits(), user=None,"
        " command=(sys.executable, '-I', '-X', 'utf8', sys.argv[3], 'signals')))\n"
        "print(getattr(found, 'title', None) or found)\n"
    )
    target = subprocess.Popen(["sleep", "60"])
    process = subprocess.Popen(
        [sys.executable, "-I", "-c", runner, str(note), str(target.pid), str(FAKE)],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        text=True,
        env={"TMPDIR": str(tmp_path)},
    )
    try:
        for _ in range(400):
            if any("armed" in e.read_text() for e in tmp_path.glob("hq-read-*/stderr.txt")):
                break
            time.sleep(0.02)
        n = 0
        while process.poll() is None and n < 400:
            (note.parent / f"örnek-{n}.txt").write_text("Örnek\n", encoding="utf-8")
            with note.open("a", encoding="utf-8"):
                pass
            n += 1
            time.sleep(0.05)
        out, _ = process.communicate(timeout=30)
        assert target.poll() is None, f"the sleep ended with {target.returncode}"
    finally:
        process.kill()
        process.wait()
        target.kill()
        target.wait()
    told = dict(pair.split("=") for pair in out.split())
    assert told == {
        "dnotify_setown": "EPERM",
        "dnotify_setsig": "EPERM",
        "dnotify_notify": "EPERM",
        "lease_setown": "EPERM",
        "lease_setsig": "EPERM",
        "lease_setlease": "EPERM",
    }


@x86_64_only
def test_the_child_changed_nothing_in_the_folder_it_could_read(probed: dict[str, Any]) -> None:
    assert probed["folder"] == ["örnek-klasör", "örnek-var.txt", "örnek.txt"]


@linux_only
def test_the_child_cannot_plant_a_start_up_file_for_the_next_python(note: Path) -> None:
    """Round 3 of the review: a .pth file in site-packages runs at every later Python start,
    before the next child's filter is in place. The child must not be able to write one."""
    name = f"zz_hq_test_plant_{os.getpid()}.pth"
    site = Path(next(p for p in sys.path if p.endswith("site-packages")))
    target = site / name
    try:
        found = read(note, fake("plants"), name=name)
        assert isinstance(found, Reading), found
        assert found.title == "plant=refused"
        assert not target.exists()
        assert isinstance(read(note), Reading)
    finally:
        target.unlink(missing_ok=True)


def _we_hold_setpcap() -> bool:
    with open("/proc/self/status", encoding="ascii") as file:
        for row in file:
            if row.startswith("CapEff:"):
                return bool(int(row.split(":")[1].strip(), 16) & (1 << 8))
    return False


@x86_64_only
def test_the_child_holds_no_capability_and_cannot_gain_one(probed: dict[str, Any]) -> None:
    status = probed["status"]
    for name in ("CapInh", "CapPrm", "CapEff", "CapAmb"):
        assert int(status[name], 16) == 0, name
    # The bounding set can be emptied only while CAP_SETPCAP is held. A plain user (as on CI)
    # cannot, and does not need to: no new privileges and no execve rule out gaining one.
    if _we_hold_setpcap():
        assert int(status["CapBnd"], 16) == 0, "CapBnd"
    assert status["NoNewPrivs"] == "1"
    assert status["Seccomp"] == "2"


@x86_64_only
@pytest.mark.parametrize("which", ["old_abi", "x32"])
def test_a_call_through_another_abi_kills_the_child(note: Path, which: str) -> None:
    found = read(note, fake(which))
    assert isinstance(found, Failure)
    assert found.reason == "the reader crashed (SIGSYS)"


@linux_only
@pytest.mark.parametrize("which", ["unconfined", "keeps_a_capability", "no_death_tie"])
def test_a_child_that_cannot_be_closed_off_does_not_read(note: Path, which: str) -> None:
    """The filter, the capability drop and the tie to the runner's death: when any one of
    them fails, the child does not read."""
    found = read(note, fake(which))
    assert isinstance(found, Failure)
    assert found.reason == isolate.NOT_CLOSED_OFF
    assert "could not be closed off" in found.detail


@linux_only
def test_the_child_holds_none_of_the_runner_s_files(tmp_path: Path, note: Path) -> None:
    """Even a file the runner left open to be passed on, and a connection it holds. It holds
    /dev/null, its stderr file and the answer file the runner opened for it."""
    left, right = socket.socketpair()
    keep_open = os.open(note, os.O_RDONLY)
    os.set_inheritable(keep_open, True)
    left.set_inheritable(True)
    try:
        found = read(note, fake("fds"))
    finally:
        os.close(keep_open)
        left.close()
        right.close()
    assert isinstance(found, Reading), found
    seen = json.loads(found.cut[0])
    assert len(seen) == 4, seen
    assert seen.pop("0") == seen.pop("1") == "/dev/null"
    assert seen.pop("2").endswith("/stderr.txt")
    ((number, answer),) = seen.items()
    assert int(number) > 2
    assert answer.endswith("/answer.json")


# The allow-list itself, pinned. A call added to it, by name or number, fails here first:
# then it needs a probe above and a reason in confine.py.

PINNED: dict[str, tuple[int, int | None]] = {
    "access": (21, None),
    "brk": (12, 214),
    "clock_getres": (229, 114),
    "clock_gettime": (228, 113),
    "clock_nanosleep": (230, 115),
    "close": (3, 57),
    "exit": (60, 93),
    "exit_group": (231, 94),
    "faccessat": (269, 48),
    "faccessat2": (439, 439),
    "fstat": (5, 80),
    "futex": (202, 98),
    "getcwd": (79, 17),
    "getdents64": (217, 61),
    "getegid": (108, 177),
    "geteuid": (107, 175),
    "getgid": (104, 176),
    "getpid": (39, 172),
    "getrandom": (318, 278),
    "getrusage": (98, 165),
    "gettid": (186, 178),
    "gettimeofday": (96, 169),
    "getuid": (102, 174),
    "lseek": (8, 62),
    "lstat": (6, None),
    "madvise": (28, 233),
    "mmap": (9, 222),
    "mprotect": (10, 226),
    "mremap": (25, 216),
    "munmap": (11, 215),
    "nanosleep": (35, 101),
    "newfstatat": (262, 79),
    "pread64": (17, 67),
    "read": (0, 63),
    "readlink": (89, None),
    "readlinkat": (267, 78),
    "readv": (19, 65),
    "rseq": (334, 293),
    "rt_sigaction": (13, 134),
    "rt_sigprocmask": (14, 135),
    "rt_sigreturn": (15, 139),
    "sched_getaffinity": (204, 123),
    "sched_yield": (24, 124),
    "set_robust_list": (273, 99),
    "sigaltstack": (131, 132),
    "stat": (4, None),
    "statx": (332, 291),
    "sysinfo": (99, 179),
    "uname": (63, 160),
    "write": (1, 64),
    "writev": (20, 66),
}
# Calls with a rule on their arguments, each with its own probe above.
WITH_A_RULE = {
    "clone": (56, 220),
    "clone3": (435, 435),
    "kill": (62, 129),
    "tgkill": (234, 131),
    "ioctl": (16, 29),
    "fcntl": (72, 25),
    "openat": (257, 56),
}
NEVER = {
    "open",
    "creat",
    "openat2",
    "rename",
    "renameat",
    "renameat2",
    "unlink",
    "unlinkat",
    "rmdir",
    "mkdir",
    "mkdirat",
    "link",
    "linkat",
    "symlink",
    "symlinkat",
    "chmod",
    "fchmod",
    "fchmodat",
    "chown",
    "fchown",
    "fchownat",
    "truncate",
    "ftruncate",
    "fallocate",
    "mknod",
    "mknodat",
    "fork",
    "vfork",
    "execve",
    "execveat",
    "socket",
    "socketpair",
    "connect",
    "accept",
    "accept4",
    "bind",
    "listen",
    "sendto",
    "sendmsg",
    "recvfrom",
    "recvmsg",
    "ptrace",
    "process_vm_readv",
    "process_vm_writev",
    "pidfd_open",
    "pidfd_getfd",
    "pidfd_send_signal",
    "unshare",
    "setns",
    "prctl",
    "seccomp",
    "bpf",
    "io_uring_setup",
    "io_uring_enter",
    "io_uring_register",
    "memfd_create",
    "userfaultfd",
    "perf_event_open",
    "getppid",
    "rt_sigqueueinfo",
    "tkill",
    "mount",
    "pivot_root",
    "chroot",
    "capset",
    "fcntl",
    "fcntl64",
    "flock",
    "inotify_init1",
    "fanotify_init",
    "timer_create",
    "setitimer",
}


def test_the_allow_list_is_exactly_this() -> None:
    assert confine.ALLOWED == PINNED
    assert not NEVER & set(confine.ALLOWED)
    rules = {
        "clone": confine._CLONE,
        "clone3": confine._CLONE3,
        "kill": confine._KILL,
        "tgkill": confine._TGKILL,
        "ioctl": confine._IOCTL,
        "fcntl": confine._FCNTL,
        "openat": confine._OPENAT,
    }
    assert rules == WITH_A_RULE
    assert confine._FCNTL_COMMANDS == (0, 1, 2, 3, 1030)  # DUPFD GETFD SETFD GETFL DUPFD_CLOEXEC
    assert confine._TCGETS == 0x5401
    assert confine._WRITE_FLAGS == (
        os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND
    ) | (os.O_TMPFILE & ~os.O_DIRECTORY)


def _numbers_checked(program: bytes) -> set[int]:
    """The call numbers the filter compares with, read back from its BPF: each "jump if
    equal" between the load of the number and the first return."""
    ops = [struct.unpack("=HBBI", program[i : i + 8]) for i in range(0, len(program), 8)]
    start = next(i for i, (code, _, _, k) in enumerate(ops) if code == 0x20 and k == 0) + 1
    found = set()
    for code, _, _, k in ops[start:]:
        if code == 0x06:
            break
        if code == 0x15:
            found.add(k)
    return found


@pytest.mark.parametrize("machine", ["x86_64", "aarch64"])
def test_the_filter_checks_only_the_pinned_calls(machine: str) -> None:
    slot = 0 if machine == "x86_64" else 1
    pinned = {pair[slot] for pair in PINNED.values() if pair[slot] is not None}
    ruled = {pair[slot] for pair in WITH_A_RULE.values()}
    assert _numbers_checked(confine._filter(machine, 4242)) == pinned | ruled


ROOT = LINUX and os.geteuid() == 0


@pytest.mark.skipif(not ROOT, reason="the child changes user only when the runner is root")
@pytest.mark.parametrize("kind", ["txt", "pdf", "docx", "xlsx"])
def test_as_root_the_real_reader_reads_as_its_own_user(tmp_path: Path, kind: str) -> None:
    source = tmp_path / f"örnek.{kind}"
    if kind == "txt":
        source.write_text("Örnek Rapor. Örnek A.Ş. yeni bir depo açtı.\n", encoding="utf-8")
    elif kind == "pdf":
        source.write_bytes(build_pdf([[Line("Örnek Rapor: Örnek A.Ş. yeni bir depo açtı.")]]))
    elif kind == "docx":
        source.write_bytes(build_docx(w_para("Örnek Rapor: Örnek A.Ş. yeni bir depo açtı.")))
    else:
        source.write_bytes(
            build_xlsx([("Sayfa1", sheet_xml([["Örnek", "Depo"], ["İzmir", "40"]]))])
        )
    os.chmod(tmp_path, 0o700)
    os.chmod(source, 0o600)  # the runner's own file: the child gets a copy
    found = read(source, user="auto")
    direct = read_file(source, name=source.name)
    assert isinstance(found, Reading), found
    assert found.text == direct.text and found.sha256 == direct.sha256


@pytest.mark.skipif(not ROOT, reason="needs root to change user")
def test_a_child_that_cannot_change_user_does_not_read(note: Path) -> None:
    found = read(note, fake("cannot_switch"), user="auto")
    assert isinstance(found, Failure)
    assert found.reason == isolate.NOT_CLOSED_OFF
    assert "could not become its own user" in found.detail


def test_by_default_a_root_runner_s_child_reads_as_its_own_user() -> None:
    assert isolate.own_users() == ROOT


# The reading folders (review of PR 22, round 2): each read's folder is its own.


def test_each_read_gets_a_folder_and_a_number_of_its_own(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    first = isolate.READER_IDS[0]
    # A folder that is there already (a read under way, or one a killed runner left) keeps
    # its number: the next read is given another one, never the same.
    (tmp_path / f"hq-read-{first}").mkdir()
    picks = iter([0, 0, 1])
    monkeypatch.setattr(secrets, "randbelow", lambda n: next(picks))
    folder, number = isolate.claim_folder()
    assert number == isolate.READER_IDS[1] != first
    assert folder == tmp_path / f"hq-read-{number}"
    assert folder.stat().st_mode & 0o777 == 0o700
    assert 65534 not in isolate.READER_IDS and 0 not in isolate.READER_IDS


def test_a_read_removes_its_folder_after(note: Path) -> None:
    before = set(Path(tempfile.gettempdir()).glob("hq-read-*"))
    found = read(note, user="auto")
    assert isinstance(found, Reading)
    assert set(Path(tempfile.gettempdir()).glob("hq-read-*")) <= before


def held_by_another_read(text: str) -> Path:
    """A reading folder as another read leaves it while its child reads, or after its runner
    was killed: its own number, its group only, and a copy of that read's file."""
    folder, number = isolate.claim_folder()
    source = folder / "source.txt"
    source.write_text(text, encoding="utf-8")
    isolate._hand_over(source, folder, number)
    source.unlink()
    return folder


@pytest.mark.skipif(not ROOT, reason="each read has a user of its own only when the runner is root")
def test_as_root_a_child_cannot_open_another_read_s_folder(tmp_path: Path) -> None:
    other = held_by_another_read("Örnek B: another Brain's file.\n")
    try:
        number = int(other.name.removeprefix("hq-read-"))
        assert other.stat().st_mode & 0o777 == 0o750 and other.stat().st_gid == number
        note = tmp_path / "örnek.txt"
        note.write_text("Örnek A: this read's own file.\n", encoding="utf-8")
        os.chmod(tmp_path, 0o700)
        found = read(note, fake("peeks"), name=str(other), user="auto")
        assert isinstance(found, Reading), found
        seen = dict(part.split("=", 1) for part in (found.title or "").split())
        uid = int(seen["uid"])
        assert uid in isolate.READER_IDS and uid != number
        assert seen["gid"] == str(uid)
        # Its own folder and copy: its own group only (the review's N2).
        assert seen["own"] == f"750:{uid}" and seen["copy"] == f"640:{uid}"
        assert seen["other_list"] == "EACCES" and seen["other_file"] == "EACCES"
        assert found.text.startswith("Örnek A")
    finally:
        shutil.rmtree(other, ignore_errors=True)


@pytest.mark.skipif(not ROOT, reason="each read has a user of its own only when the runner is root")
def test_as_root_two_reads_at_once_cannot_see_each_other(tmp_path: Path) -> None:
    """Two runners on one machine, each reading at the same moment."""
    notes = []
    for letter in "AB":
        note = tmp_path / f"örnek-{letter}.txt"
        note.write_text(f"Örnek {letter}: a file.\n", encoding="utf-8")
        notes.append(note)
    os.chmod(tmp_path, 0o700)

    def folders() -> set[Path]:
        return {f for f in Path(tempfile.gettempdir()).glob("hq-read-*") if f.is_dir()}

    async def both() -> list[Reading | Failure]:
        before = folders()
        first = asyncio.ensure_future(
            read_in_child(
                notes[0],
                mime=None,
                name="a",
                file_date=None,
                limits=ReadLimits(),
                command=fake("slow"),
            )
        )
        for _ in range(100):
            await asyncio.sleep(0.02)
            if folders() - before:
                break
        (theirs,) = folders() - before
        second = await read_in_child(
            notes[1],
            mime=None,
            name=str(theirs),
            file_date=None,
            limits=ReadLimits(),
            command=fake("peeks"),
        )
        return [await first, second]

    first, second = asyncio.run(both())
    assert isinstance(first, Reading) and isinstance(second, Reading), (first, second)
    assert "other_list=EACCES" in (second.title or "")
    assert "other_file=EACCES" in (second.title or "")


# ---------- a count, and a range of pages ----------


def test_the_child_counts_the_pages_of_a_pdf_without_reading_its_text(tmp_path: Path) -> None:
    from pdf_builder import Line, build_pdf

    from record_service.reading.isolate import count_in_child
    from record_service.reading.wire import Counted

    path = tmp_path / "uzun.pdf"
    path.write_bytes(build_pdf([[Line(f"Örnek sayfa {i}")] for i in range(1, 76)]))
    counted = asyncio.run(count_in_child(path, mime=None, name=path.name, limits=ReadLimits()))
    assert isinstance(counted, Counted)
    assert (counted.pages_count, counted.mime) == (75, "application/pdf")
    assert counted.sha256 == read_file(path).sha256 and counted.bytes == path.stat().st_size
    ranged = read(path, pages=(51, 75))
    assert isinstance(ranged, Reading)
    assert [page for page in {p.page for p in ranged.passages}] == list(range(51, 76))
    assert ranged.pages_count == 25 and ranged.sha256 == counted.sha256
