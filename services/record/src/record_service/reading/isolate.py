"""Reads one file in a child process that is closed off, and checks what comes back.

The runner never reads a dropped file in its own process. A file that makes a library hang,
crash or eat memory costs only the child: the kill timer and the memory cap end it, and the
runner gets a plain reason instead.

The child is a fresh interpreter (not a fork), so it shares no database connection, no open
file and no memory with the runner. It gets an empty environment, so it holds no address and
no password. It is started with only /dev/null, its stderr file and its answer file open
(close_fds), so it holds none of the runner's other files: no database connection. It gets the
file's path in a job file. The runner opens the answer file itself and hands the child the open
file descriptor, so the child never has to open a file for writing (on Linux it cannot).

Nothing the child starts may outlive the read. On Linux the child cannot start a process at all
(a seccomp allow-list, see confine.py), and it dies with the runner (PR_SET_PDEATHSIG). When it
cannot set these up it does not read (exit code 5). As a second line, the runner kills the
child's process group while the child is still there to hold the group's number, and after
every read kills every process that came back to it as an orphan (it is a child subreaper).
Elsewhere than Linux only the process group is killed, and only when the child itself had to
be stopped: a process there that the child started could outlive the read.

Each read has a folder of its own in the temporary folder, named after a number from
READER_IDS. The folder is made with one call that fails when the name is taken, so two reads
never share a number, also two runners on one machine. When the runner runs as root (the
container), that number is also the user and group the child reads as, and only that group
may enter the folder: a child cannot open another read's folder, a live one or one that a
killed runner left behind. A folder left behind keeps its number taken until it is removed,
so no later child gets that group while the folder is there. The runner removes such folders
when it starts (clear_stale_folders).
"""

import asyncio
import contextlib
import json
import os
import secrets
import shutil
import signal
import sys
import tempfile
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Literal

from ..reader.result import Limits
from ..settings import ReadLimits
from .child import (
    EXIT_BAD_JOB,
    EXIT_NOT_CLOSED_OFF,
    EXIT_OUT_OF_MEMORY,
    EXIT_READER_UNREADABLE,
    EXIT_TOO_LARGE,
)
from .confine import LINUX, become_subreaper, orphans
from .wire import BadAnswer, Counted, Reading, from_count_wire, from_wire

CHILD = (sys.executable, "-I", "-X", "utf8", "-m", "record_service.reading.child")
"""-I: no PYTHON* settings, no user packages, not the current folder on the path."""

_STDERR_KEEP = 300

ANSWER_MAX = 4 * Limits().max_chars + 64 * 1024 * 1024
"""The most bytes an answer (or the child's stderr) may have. An honest answer is the text,
at most max_chars characters of at most 4 bytes each, plus the passages' small numbers and
headings. The child's RLIMIT_FSIZE stops a larger write, and the runner refuses a larger file
before it reads one byte of it."""

_FOLDER_PREFIX = "hq-read-"

NOT_CLOSED_OFF = "this machine could not close the reader off, so the file was not read"

READER_IDS = range(30000, 60000)
"""The numbers of the reading folders. When the runner runs as root, each read's child reads
as the user and group of its folder's number. No account has these ids: such a user owns no
file and runs no other process. All are below 65536, so they also exist in a container whose
user ids are mapped onto a range of 65536."""


def own_users() -> bool:
    """True when each child reads as a user of its own: the runner is root on Linux (the
    production container). Else the child is the runner's own user (a laptop: see child.py
    for what that leaves)."""
    return LINUX and os.geteuid() == 0


def claim_folder() -> tuple[Path, int]:
    """A new reading folder, 0700, and its number. The name is the number, and mkdir fails
    when it is there already, so a number in use (or left behind) is never handed out twice."""
    root = Path(tempfile.gettempdir())
    for _ in range(1000):
        number = READER_IDS[secrets.randbelow(len(READER_IDS))]
        folder = root / f"{_FOLDER_PREFIX}{number}"
        try:
            folder.mkdir(mode=0o700)
        except FileExistsError:
            continue
        return folder, number
    raise OSError("no free reading folder: clear the temporary folder")


_LIVE: set[int] = set()
"""The reading children that are running now. Never swept as orphans."""
_spawning = 0
_subreaper: bool | None = None


@dataclass(frozen=True, slots=True)
class Failure:
    """The child gave no usable answer. `reason` is plain words for the record and the screen.
    `detail` is for the runner's log only: the end of what the child wrote on stderr."""

    reason: str
    detail: str = ""
    code: str | None = None
    """The reason code (REASON_CODES) when the runner knows it better than the words say."""


def _megabytes(n: int) -> str:
    return f"{n / 1024**3:.1f} GB" if n >= 1024**3 else f"{n // 1024**2} MB"


def _quiet() -> contextlib.suppress:
    """Ignores a process that is already gone or not ours."""
    return contextlib.suppress(ProcessLookupError, ChildProcessError, PermissionError)


def _kill(process: asyncio.subprocess.Process) -> None:
    """Kills the child's process group: the child and anything it started that is still in
    the group. Only while the child is not yet reaped: until then it holds the group's
    number, so the number cannot have passed to a new, unrelated group."""
    if process.returncode is not None:
        return
    try:
        if hasattr(os, "killpg"):
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except (ProcessLookupError, PermissionError):
        pass


async def sweep() -> int:
    """Kills and reaps every process that came back to the runner as an orphan, until none is
    left: what a child started and that left its group. Returns how many it found. Only on
    Linux, and only when the runner is a subreaper; otherwise nothing can come back."""
    if not LINUX or not _subreaper or _spawning:
        return 0  # while a child is being started its pid is not yet in _LIVE
    found = 0
    for _ in range(100):
        strays = [pid for pid in orphans(os.getpid()) if pid not in _LIVE]
        if not strays:
            break
        found += len(strays)
        for pid in strays:
            with _quiet():
                os.kill(pid, signal.SIGKILL)
        await asyncio.sleep(0.01)
        for pid in strays:
            with _quiet():
                os.waitpid(pid, os.WNOHANG)
    return found


def clear_stale_folders(older_than_seconds: float) -> int:
    """Removes reading folders a runner left behind when it was killed mid-read: they hold a
    copy of a file's text. Only folders older than any read may last. Returns how many."""
    root = Path(tempfile.gettempdir())
    cleared = 0
    now = time.time()
    try:
        entries = list(root.glob(_FOLDER_PREFIX + "*"))
    except OSError:
        return 0
    for folder in entries:
        try:
            if folder.is_symlink() or not folder.is_dir():
                continue
            info = folder.stat()
            if info.st_uid != os.getuid() or now - info.st_mtime < older_than_seconds:
                continue
        except OSError:
            continue
        shutil.rmtree(folder, ignore_errors=True)
        cleared += 1
    return cleared


def _hand_over(path: Path, folder: Path, gid: int) -> Path:
    """A copy of `path` in the reading folder, for a child of another user: the folder may be
    entered and the copy read by group `gid` only. The runner (root) still owns both, so it
    can remove them without any right to other users' files. The runner's own files stay its
    own."""
    os.chown(folder, -1, gid)
    os.chmod(folder, 0o750)
    try:
        source = path.open("rb")
    except OSError:
        return path  # nothing to copy: the child finds no file there either, and says so
    copy = folder / ("file" + "".join(c for c in path.suffix[:16] if c.isalnum() or c == "."))
    with source, open(copy, "xb") as target:
        shutil.copyfileobj(source, target, 1024 * 1024)
    os.chown(copy, -1, gid)
    os.chmod(copy, 0o640)
    return copy


def _tail(path: Path) -> str:
    try:
        with path.open("rb") as file:
            file.seek(0, os.SEEK_END)
            file.seek(max(0, file.tell() - _STDERR_KEEP))
            raw = file.read()
    except OSError:
        return ""
    text = raw.decode("utf-8", "replace")
    return "".join(c if c.isprintable() else " " for c in " ".join(text.split()))


def _signal_name(number: int) -> str:
    try:
        return signal.Signals(number).name
    except ValueError:
        return f"signal {number}"


async def _end(process: asyncio.subprocess.Process) -> None:
    """After a read, whichever way it ended: nothing the child started is left running."""
    _kill(process)
    await process.wait()
    _LIVE.discard(process.pid)
    await sweep()


async def read_in_child(
    path: Path,
    *,
    mime: str | None,
    name: str | None,
    file_date: date | None,
    limits: ReadLimits,
    command: Sequence[str] = CHILD,
    user: tuple[int, int] | None | Literal["auto"] = "auto",
    web: bool = False,
    pages: tuple[int, int] | None = None,
) -> Reading | Failure:
    """Reads `path` in a child. Never raises for what the child does. When this coroutine is
    cancelled, the child is killed before the cancellation goes on.

    `user`: who the child reads as. "auto": the user and group of the reading folder's
    number when own_users(), else the runner's own user. With a user of its own, the child
    gets a copy of the file in its reading folder, which only that user's group may enter,
    and nothing else of the runner's.

    `pages`: a range of a long PDF, (first, last), 1-based and inclusive. Only those pages are
    read, numbered by their place in the whole file."""
    job: dict[str, Any] = {"web": web}
    if pages is not None:
        job["pages"] = list(pages)
    return await _run(
        path,
        mime=mime,
        name=name,
        file_date=file_date,
        limits=limits,
        command=command,
        user=user,
        job=job,
        check=from_wire,
    )


async def count_in_child(
    path: Path,
    *,
    mime: str | None,
    name: str | None,
    limits: ReadLimits,
    command: Sequence[str] = CHILD,
    user: tuple[int, int] | None | Literal["auto"] = "auto",
) -> Counted | Failure:
    """The same child, asked only for the file's SHA-256, its kind and the pages a PDF states:
    no text is read."""
    return await _run(
        path,
        mime=mime,
        name=name,
        file_date=None,
        limits=limits,
        command=command,
        user=user,
        job={"count_only": True},
        check=from_count_wire,
    )


async def _run[T](
    path: Path,
    *,
    mime: str | None,
    name: str | None,
    file_date: date | None,
    limits: ReadLimits,
    command: Sequence[str],
    user: tuple[int, int] | None | Literal["auto"],
    job: dict[str, Any],
    check: Callable[[object], T],
) -> T | Failure:
    global _spawning, _subreaper
    if _subreaper is None:
        _subreaper = become_subreaper()
    room, number = claim_folder()
    try:
        as_user = ((number, number) if own_users() else None) if user == "auto" else user
        return await _read_in(
            room, path, mime, name, file_date, limits, command, as_user, job, check
        )
    finally:
        shutil.rmtree(room, ignore_errors=True)


async def _read_in[T](
    room: Path,
    path: Path,
    mime: str | None,
    name: str | None,
    file_date: date | None,
    limits: ReadLimits,
    command: Sequence[str],
    as_user: tuple[int, int] | None,
    extra: dict[str, Any],
    check: Callable[[object], T],
) -> T | Failure:
    global _spawning
    folder = str(room)
    if as_user is not None:
        path = _hand_over(path, room, as_user[1])
    job = room / "job.json"
    answer = room / "answer.json"
    errors = room / "stderr.txt"
    job.write_text(
        json.dumps(
            {
                "path": str(path.resolve()),
                "mime": mime,
                "name": name,
                "file_date": file_date.isoformat() if file_date else None,
                **extra,
                "memory_bytes": limits.memory_bytes,
                "file_bytes": ANSWER_MAX,
                "parent_pid": os.getpid(),
                "user": list(as_user) if as_user is not None else None,
            }
        ),
        encoding="utf-8",
    )
    out = os.open(answer, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_CLOEXEC, 0o600)
    _spawning += 1
    try:
        with errors.open("wb") as err:
            process = await asyncio.create_subprocess_exec(
                *command,
                str(job),
                str(out),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=err,
                env={},
                cwd=folder,
                start_new_session=True,
                close_fds=True,
                pass_fds=(out,),
            )
        _LIVE.add(process.pid)
    finally:
        _spawning -= 1
        os.close(out)
    try:
        code = await asyncio.wait_for(process.wait(), limits.timeout_seconds)
    except TimeoutError:
        await _end(process)
        seconds = limits.timeout_seconds
        return Failure(
            f"reading took longer than {seconds:g} second{'' if seconds == 1 else 's'}, "
            "so it was stopped",
            _tail(errors),
        )
    except BaseException:
        await asyncio.shield(_end(process))
        raise
    await _end(process)

    detail = _tail(errors)
    if code == EXIT_OUT_OF_MEMORY:
        return Failure(
            f"reading needed more memory than the cap of {_megabytes(limits.memory_bytes)}",
            detail,
        )
    if code == EXIT_NOT_CLOSED_OFF:
        return Failure(NOT_CLOSED_OFF, detail)
    if code == EXIT_TOO_LARGE:
        return Failure(
            f"the reader's answer was larger than the cap of {_megabytes(ANSWER_MAX)}", detail
        )
    if code == EXIT_READER_UNREADABLE:
        return Failure("the reading user cannot load the reader's code", detail)
    if code == EXIT_BAD_JOB:
        return Failure("the reader could not start on this file", detail)
    if code < 0:
        if code == -signal.SIGKILL:
            return Failure("the reader was stopped by the system, most likely for memory", detail)
        return Failure(f"the reader crashed ({_signal_name(-code)})", detail)
    if code != 0:
        return Failure(f"the reader stopped with an error (exit code {code})", detail)
    try:
        size = answer.stat().st_size
    except OSError:
        size = 0
    if size > ANSWER_MAX:
        return Failure(f"the reader's answer is too large ({_megabytes(size)})", detail)
    try:
        return check(json.loads(answer.read_text(encoding="utf-8")))
    except (OSError, ValueError, RecursionError, BadAnswer) as error:
        what = str(error) if isinstance(error, BadAnswer) else type(error).__name__
        return Failure(f"the reader's answer did not check out: {what}", detail)
