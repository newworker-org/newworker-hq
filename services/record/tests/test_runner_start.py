"""What the runner does before its first task: it hides itself from its user's other
processes, and it will not start where the reading child cannot be closed off. Each runs in a
process of its own, so the test process keeps its own settings. No database."""

import subprocess
import sys
from pathlib import Path

import pytest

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
print("dumpable", ctypes.CDLL(None).prctl(3, 0, 0, 0, 0))
"""


def start(tmp_path: Path, *command: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", "-c", START, str(tmp_path), *command],
        env={"TMPDIR": str(tmp_path)},
        capture_output=True,
        text=True,
        timeout=60,
    )


@pytest.mark.skipif(not LINUX, reason="PR_SET_DUMPABLE is Linux only")
def test_the_runner_hides_itself_and_checks_a_read_before_it_starts(tmp_path: Path) -> None:
    done = start(tmp_path)
    assert done.returncode == 0, done.stdout + done.stderr
    assert done.stdout.strip().splitlines()[-1] == "dumpable 0"


@pytest.mark.skipif(not LINUX, reason="the reading child is closed off on Linux only")
def test_the_runner_does_not_start_where_the_child_cannot_be_closed_off(tmp_path: Path) -> None:
    done = start(tmp_path, sys.executable, "-I", "-X", "utf8", str(FAKE), "unconfined")
    assert done.returncode == 3, done.stdout + done.stderr
    assert "refused: The record runner does not start: its check read failed" in done.stdout
    assert "could not close the reader off" in done.stdout
