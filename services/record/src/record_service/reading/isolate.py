"""Reads one file in a child process that is closed off, and checks what comes back.

The runner never reads a dropped file in its own process. A file that makes a library hang,
crash or eat memory costs only the child: the kill timer and the memory cap end it, and the
runner gets a plain reason instead.

The child is a fresh interpreter (not a fork), so it shares no database connection, no open
file and no memory with the runner. It gets an empty environment, so it holds no address and
no password. It gets the file's path in a job file and leaves its answer in a file next to it.
"""

import asyncio
import json
import os
import signal
import sys
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from ..settings import ReadLimits
from .child import EXIT_BAD_JOB, EXIT_OUT_OF_MEMORY
from .wire import BadAnswer, Reading, from_wire

CHILD = (sys.executable, "-I", "-X", "utf8", "-m", "record_service.reading.child")
"""-I: no PYTHON* settings, no user packages, not the current folder on the path."""

_STDERR_KEEP = 300


@dataclass(frozen=True, slots=True)
class Failure:
    """The child gave no usable answer. `reason` is plain words for the record and the screen.
    `detail` is for the runner's log only: the end of what the child wrote on stderr."""

    reason: str
    detail: str = ""


def _megabytes(n: int) -> str:
    return f"{n / 1024**3:.1f} GB" if n >= 1024**3 else f"{n // 1024**2} MB"


def _kill(process: asyncio.subprocess.Process) -> None:
    if process.returncode is not None:
        return
    try:
        if hasattr(os, "killpg"):
            os.killpg(process.pid, signal.SIGKILL)  # the child and anything it started
        else:
            process.kill()
    except ProcessLookupError:
        pass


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


async def read_in_child(
    path: Path,
    *,
    mime: str | None,
    name: str | None,
    file_date: date | None,
    limits: ReadLimits,
    command: Sequence[str] = CHILD,
) -> Reading | Failure:
    """Reads `path` in a child. Never raises for what the child does. When this coroutine is
    cancelled, the child is killed before the cancellation goes on."""
    with tempfile.TemporaryDirectory(prefix="hq-read-") as folder:
        job = Path(folder) / "job.json"
        answer = Path(folder) / "answer.json"
        errors = Path(folder) / "stderr.txt"
        job.write_text(
            json.dumps(
                {
                    "path": str(path.resolve()),
                    "mime": mime,
                    "name": name,
                    "file_date": file_date.isoformat() if file_date else None,
                    "memory_bytes": limits.memory_bytes,
                }
            ),
            encoding="utf-8",
        )
        with errors.open("wb") as err:
            process = await asyncio.create_subprocess_exec(
                *command,
                str(job),
                str(answer),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=err,
                env={},
                cwd=folder,
                start_new_session=True,
            )
        try:
            code = await asyncio.wait_for(process.wait(), limits.timeout_seconds)
        except TimeoutError:
            _kill(process)
            await process.wait()
            seconds = limits.timeout_seconds
            return Failure(
                f"reading took longer than {seconds:g} second{'' if seconds == 1 else 's'}, "
                "so it was stopped",
                _tail(errors),
            )
        except BaseException:
            _kill(process)
            await asyncio.shield(process.wait())
            raise

        detail = _tail(errors)
        if code == EXIT_OUT_OF_MEMORY:
            return Failure(
                f"reading needed more memory than the cap of {_megabytes(limits.memory_bytes)}",
                detail,
            )
        if code == EXIT_BAD_JOB:
            return Failure("the reader could not start on this file", detail)
        if code < 0:
            if code == -signal.SIGKILL:
                return Failure(
                    "the reader was stopped by the system, most likely for memory", detail
                )
            return Failure(f"the reader crashed ({_signal_name(-code)})", detail)
        if code != 0:
            return Failure(f"the reader stopped with an error (exit code {code})", detail)
        try:
            return from_wire(json.loads(answer.read_text(encoding="utf-8")))
        except (OSError, ValueError, RecursionError, BadAnswer) as error:
            what = str(error) if isinstance(error, BadAnswer) else type(error).__name__
            return Failure(f"the reader's answer did not check out: {what}", detail)
