"""What the runner does before its first task: it hides itself from its user's other
processes, and it will not start where the reading child cannot be closed off. Each runs in a
process of its own, so the test process keeps its own settings. No database."""

import asyncio
import contextlib
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import pytest

from record_service import runner
from record_service.reading.isolate import Failure
from record_service.settings import RunnerSettings

FAKE = Path(__file__).resolve().parent / "fake_child.py"
LINUX = sys.platform.startswith("linux")

START = """
import asyncio, ctypes, sys
from pathlib import Path
from record_service.runner import NotClosedOff, prepare
from record_service.settings import RunnerSettings
command = tuple(sys.argv[2:]) or None
url = "postgres://ornek@localhost/hq"
settings = RunnerSettings(database_url=url, storage_dir=Path(sys.argv[1]))
try:
    if command:
        asyncio.run(prepare(settings, log=print, child_command=command))
    else:
        asyncio.run(prepare(settings, log=print))
except NotClosedOff as error:
    print("refused:", error)
    sys.exit(3)
with open("/proc/self/status", encoding="ascii") as status:
    rows = [row.partition(":") for row in status]
caps = {k: v.strip() for k, _, v in rows if k.startswith("Cap")}
print("caps", " ".join(f"{k}={caps[k]}" for k in sorted(caps)))
print("dumpable", ctypes.CDLL(None).prctl(3, 0, 0, 0, 0))
"""


def start(
    tmp_path: Path, *command: str, above: tuple[str, ...] = ()
) -> subprocess.CompletedProcess[str]:
    # TMPDIR must be enterable by others: as root, the check read is done by another user.
    folder = Path(tempfile.mkdtemp(prefix="hq-test-"))
    folder.chmod(0o711)
    try:
        return subprocess.run(
            [*above, sys.executable, "-I", "-c", START, str(tmp_path), *command],
            env={"TMPDIR": str(folder)},
            capture_output=True,
            text=True,
            timeout=60,
        )
    finally:
        shutil.rmtree(folder, ignore_errors=True)


@pytest.mark.skipif(not LINUX or os.geteuid() != 0, reason="the child changes user only as root")
def test_as_root_the_runner_will_not_start_when_its_child_cannot_reach_the_reading_folder(
    tmp_path: Path,
) -> None:
    closed = tmp_path / "closed"
    closed.mkdir(mode=0o700)
    done = subprocess.run(
        [sys.executable, "-I", "-c", START, str(tmp_path)],
        env={"TMPDIR": str(closed)},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 3, done.stdout + done.stderr
    assert "the child could not read the check file" in done.stdout


@pytest.mark.skipif(not LINUX, reason="PR_SET_DUMPABLE is Linux only")
def test_the_runner_hides_itself_and_checks_a_read_before_it_starts(tmp_path: Path) -> None:
    done = start(tmp_path)
    assert done.returncode == 0, done.stdout + done.stderr
    assert done.stdout.strip().splitlines()[-1] == "dumpable 0"


ROOT = LINUX and os.geteuid() == 0
KEPT = 0xE1
"""CAP_CHOWN, CAP_KILL, CAP_SETGID and CAP_SETUID: bits 0, 5, 6 and 7."""


@pytest.mark.skipif(not ROOT, reason="only a root runner holds capabilities to give up")
def test_a_root_runner_keeps_only_the_four_rights_it_uses_and_still_reads(tmp_path: Path) -> None:
    done = start(tmp_path)
    assert done.returncode == 0, done.stdout + done.stderr
    caps = dict(
        part.split("=") for part in done.stdout.split("caps ", 1)[1].splitlines()[0].split()
    )
    assert {k: int(v, 16) for k, v in caps.items()} == {
        "CapAmb": 0,
        "CapBnd": KEPT,
        "CapEff": KEPT,
        "CapInh": 0,
        "CapPrm": KEPT,
    }


@pytest.mark.skipif(not ROOT or shutil.which("setpriv") is None, reason="needs root and setpriv")
def test_a_root_runner_that_cannot_give_up_its_other_rights_does_not_start(
    tmp_path: Path,
) -> None:
    # Without CAP_SETPCAP the runner cannot empty its bounding set of the rest.
    done = start(tmp_path, above=("setpriv", "--bounding-set=-setpcap", "--inh-caps=-all"))
    assert done.returncode == 3, done.stdout + done.stderr
    assert "could not give up the rights it does not use" in done.stdout


@pytest.mark.parametrize("production", [True, False])
def test_in_production_every_reading_folder_is_removed_at_start(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, production: bool
) -> None:
    """The container holds one runner, so at its start no read is under way: a folder from a
    few seconds ago is a killed runner's too. Elsewhere another runner may be reading."""
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    fresh = tmp_path / "hq-read-31234"
    fresh.mkdir()
    (fresh / "file.txt").write_text("Örnek: a file's copy.", encoding="utf-8")
    monkeypatch.setattr(runner, "hide_from_same_user", lambda: True)
    monkeypatch.setattr(runner, "keep_only_capabilities", lambda keep: True)

    async def not_read(*args: Any, **kwargs: Any) -> Failure:
        return Failure("not read in this test")

    monkeypatch.setattr(runner, "read_in_child", not_read)
    settings = RunnerSettings(
        database_url="postgres://ornek@localhost/hq", storage_dir=tmp_path, production=production
    )
    with contextlib.suppress(runner.NotClosedOff):  # the check read is not done here
        asyncio.run(runner.prepare(settings, log=lambda line: None))
    assert fresh.exists() is not production


@pytest.mark.skipif(not LINUX, reason="the reading child is closed off on Linux only")
def test_the_runner_does_not_start_where_the_child_cannot_be_closed_off(tmp_path: Path) -> None:
    done = start(tmp_path, sys.executable, "-I", "-X", "utf8", str(FAKE), "unconfined")
    assert done.returncode == 3, done.stdout + done.stderr
    assert "refused: The record runner does not start: its check read failed" in done.stdout
    assert "could not close the reader off" in done.stdout


def test_serve_prepares_before_its_first_task(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Without prepare() the runner would stay dumpable, would not check the child and would
    not clear stale folders. serve() must call it before it takes a task."""
    done: list[str] = []

    class Pool:
        async def close(self) -> None:
            done.append("close")

    async def connect(url: str) -> Pool:
        return Pool()

    class Data:
        def __init__(self, pool: Pool) -> None:
            pass

        async def check_login(self) -> str:
            return "hq_record"

    async def prepare(settings: RunnerSettings, log: Any = None, **kw: Any) -> None:
        done.append("prepare")

    class Runner:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        async def run_forever(self, stop: asyncio.Event) -> None:
            done.append("take")

    monkeypatch.setattr(runner, "connect", connect)
    monkeypatch.setattr(runner, "Data", Data)
    monkeypatch.setattr(runner, "prepare", prepare)
    monkeypatch.setattr(runner, "Runner", Runner)
    settings = RunnerSettings(database_url="postgres://ornek@localhost/hq", storage_dir=tmp_path)
    asyncio.run(runner.serve(settings, log=lambda line: None))
    assert done == ["prepare", "take", "close"]
