"""The reviewer's attack on the R2 secret (review of PR 22, M2), one layer at a time.

The attack: a hostile file's reader, inside the real closed-off child, reads every
/proc/<pid>/environ it can and looks for R2_SECRET_ACCESS_KEY (fake_child.py "spies"). Each
test starts a small runner in a process of its own, under a shell that keeps the secret in
its environment or that hands over with exec, and says which pids the child found.

The layers:
  1. the runner hides itself (PR_SET_DUMPABLE 0), first thing;
  2. the runner wipes the secrets from its own environment once read;
  3. nothing above the runner holds them: the container starts it with exec, and in
     production the runner refuses to start otherwise;
  4. when the runner is root (the container), the child reads as its own user (65534).
1 to 3 are shown as a plain user: when these tests run as root, the runner is started as
uid 65533 with no capabilities. 4 needs root. No database, no network.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from record_service import runner
from record_service.settings import SECRET_NAMES, RunnerSettings

LINUX = sys.platform.startswith("linux")
ROOT = LINUX and os.geteuid() == 0
FAKE = Path(__file__).resolve().parent / "fake_child.py"
SECRET = "ornek-spy-secret-" + "0" * 40
PLAIN_USER = 65533

pytestmark = pytest.mark.skipif(not LINUX, reason="/proc and the filter are Linux only")

RUNNER = """
import asyncio, os, sys, tempfile
from pathlib import Path
from record_service.reading import confine
from record_service.reading.isolate import read_in_child
from record_service.settings import SECRET_NAMES, ReadLimits
flags = sys.argv[1].split(",")
if "hide" in flags:
    confine.hide_from_same_user()
if "forget" in flags:
    confine.forget_environment(SECRET_NAMES)
user = (65534, 65534) if "user" in flags else None
folder = Path(tempfile.mkdtemp(prefix="hq-spy-"))
note = folder / "örnek.txt"
note.write_text("Örnek Rapor. Örnek A.Ş. yeni bir depo açtı.\\n", encoding="utf-8")
private = folder / "private"
private.write_text("Örnek gizli", encoding="utf-8")
os.chmod(private, 0o600)
found = asyncio.run(read_in_child(
    note, mime="text/plain", name=str(private), file_date=None,
    limits=ReadLimits(timeout_seconds=30),
    command=(sys.executable, "-I", "-X", "utf8", sys.argv[2], "spies"), user=user))
print("me", os.getpid())
print("parent", os.getppid())
print("title", getattr(found, "title", found))
print("above", confine.ancestors_holding(SECRET_NAMES))
"""


def attack(flags: str, *, exec_: bool, as_plain_user: bool) -> dict[str, str]:
    """Starts the runner above under bash, with the secret in bash's environment."""
    python = f'{sys.executable} -I -c "$RUNNER" {flags or "-"} {FAKE}'
    script = f"exec {python}" if exec_ else f"{python}; true"  # "; true": bash must stay
    command = ["bash", "-c", script]
    if as_plain_user and ROOT:
        command = [
            "setpriv",
            f"--reuid={PLAIN_USER}",
            f"--regid={PLAIN_USER}",
            "--clear-groups",
            "--inh-caps=-all",
            "--bounding-set=-all",
            *command,
        ]
    done = subprocess.run(
        command,
        env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "RUNNER": RUNNER, **secrets()},
        capture_output=True,
        text=True,
        timeout=90,
        cwd="/",
    )
    assert done.returncode == 0, done.stdout + done.stderr
    lines = dict(line.split(" ", 1) for line in done.stdout.splitlines() if " " in line)
    assert lines["title"].startswith("found="), done.stdout + done.stderr
    return lines


def secrets() -> dict[str, str]:
    return {"R2_SECRET_ACCESS_KEY": SECRET, "RECORD_DATABASE_URL": "postgres://ornek@x/hq"}


def found(lines: dict[str, str]) -> list[int]:
    return [int(p) for p in lines["title"].split("found=[")[1].split("]")[0].split(",") if p]


needs_setpriv = pytest.mark.skipif(
    ROOT and shutil.which("setpriv") is None, reason="needs setpriv to run as a plain user"
)


@needs_setpriv
def test_without_any_layer_the_child_reads_the_secret_from_the_runner_and_the_shell() -> None:
    # The attack works, so the tests below can fail.
    lines = attack("", exec_=False, as_plain_user=True)
    assert set(found(lines)) == {int(lines["me"]), int(lines["parent"])}
    assert lines["above"] == f"[{lines['parent']}]"
    assert "private=open" in lines["title"]  # the same user reads the runner's own files


@needs_setpriv
def test_layer_1_a_hidden_runner_cannot_be_read() -> None:
    assert found(attack("hide", exec_=True, as_plain_user=True)) == []


@needs_setpriv
def test_layer_2_a_runner_that_forgot_its_secrets_shows_none() -> None:
    lines = attack("forget", exec_=True, as_plain_user=True)  # not hidden: only the wipe
    assert found(lines) == []


@needs_setpriv
def test_layer_3_with_exec_nothing_above_holds_the_secret() -> None:
    lines = attack("hide,forget", exec_=True, as_plain_user=True)
    assert found(lines) == []
    assert lines["above"] == "[]"


@needs_setpriv
def test_what_still_holds_on_a_laptop_a_shell_above_the_runner_can_be_read() -> None:
    # Said plainly in reading/child.py: the same user reads a wrapper's environment. The
    # runner sees it too, says so, and refuses to start in production (test below).
    lines = attack("hide,forget", exec_=False, as_plain_user=True)
    assert found(lines) == [int(lines["parent"])]
    assert lines["above"] == f"[{lines['parent']}]"


@pytest.mark.skipif(not ROOT, reason="the child changes user only when the runner is root")
def test_layer_4_a_root_runner_s_child_reads_as_its_own_user_and_sees_nothing() -> None:
    # A decoy that holds the secret and has no capabilities: the wrapper the reviewer used.
    decoy = subprocess.Popen(
        ["setpriv", "--inh-caps=-all", "--bounding-set=-all", "sleep", "60"],
        env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), **secrets()},
    )
    try:
        same = attack("hide,forget", exec_=True, as_plain_user=False)
        assert decoy.pid in found(same)  # a root child without the switch reads it
        assert "private=open" in same["title"]
        own = attack("hide,forget,user", exec_=True, as_plain_user=False)
        assert found(own) == []
        assert "uid=65534 gid=65534 private=refused" in own["title"]
    finally:
        decoy.kill()
        decoy.wait()


def test_forget_environment_wipes_the_kernel_s_copy_too() -> None:
    probe = (
        "import os\n"
        "from record_service.reading.confine import forget_environment\n"
        "n = forget_environment(('R2_SECRET_ACCESS_KEY', 'RECORD_DATABASE_URL'))\n"
        "shown = open('/proc/self/environ', 'rb').read()\n"
        "print(n, b'ornek-spy-secret' in shown, 'ORNEK_KEEP=Örnek' in shown.decode(),"
        " 'R2_SECRET_ACCESS_KEY' in os.environ)\n"
    )
    done = subprocess.run(
        [sys.executable, "-I", "-c", probe],
        env={**secrets(), "ORNEK_KEEP": "Örnek"},
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert done.stdout.split() == ["2", "False", "True", "False"], done.stderr


def settings(production: bool) -> RunnerSettings:
    return RunnerSettings(database_url="x", storage_dir=Path("/srv"), production=production)


def test_in_production_the_runner_will_not_start_below_a_process_that_holds_its_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(runner, "ancestors_holding", lambda names: [4242])
    with pytest.raises(runner.HeldAbove, match="process 4242 above the runner holds"):
        runner.check_ancestors(settings(production=True))
    logs: list[str] = []
    runner.check_ancestors(settings(production=False), log=logs.append)
    assert logs and "process 4242" in logs[0]
    monkeypatch.setattr(runner, "ancestors_holding", lambda names: [])
    runner.check_ancestors(settings(production=True))


def test_the_real_runner_refuses_under_a_shell_in_production_and_starts_with_exec() -> None:
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HQ_ENV": "production",
        "RECORD_DATABASE_URL": "postgres://hq_record:ornek@127.0.0.1:1/hq",
        "R2_ENDPOINT": "https://" + "0" * 32 + ".eu.r2.cloudflarestorage.com",
        "R2_BUCKET": "hq-files",
        "R2_ACCESS_KEY_ID": "a" * 32,
        "R2_SECRET_ACCESS_KEY": "b" * 64,
    }
    start = f"{sys.executable} -I -m record_service.runner"
    for script, refused in ((f"{start}; true", True), (f"exec {start}", False)):
        done = subprocess.run(
            ["bash", "-c", script], env=env, capture_output=True, text=True, timeout=60
        )
        assert ("The record runner does not start" in done.stderr) is refused, done.stderr
        assert "b" * 64 not in done.stdout + done.stderr
    assert SECRET_NAMES[0] == "RECORD_DATABASE_URL"
