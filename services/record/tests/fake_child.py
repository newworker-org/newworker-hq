"""The real child process, with a fake reader in place of read_file. Only for tests.

    python -I -X utf8 tests/fake_child.py <which> <job.json> <answer.json>

Everything around the reader is the real child: the memory cap, the network shut off, the
answer file. So the tests show what the runner does when a reader hangs, eats memory, crashes
or answers nonsense.
"""

import os
import socket
import sys
import time
from dataclasses import replace
from pathlib import Path
from typing import Any

from record_service.reader import read_file
from record_service.reading.child import main


def sleeps(path: Path, **hints: Any) -> Any:
    time.sleep(600)


def slow(path: Path, **hints: Any) -> Any:
    """Takes a while, then reads for real. For watching the beat while a file is read."""
    time.sleep(1.5)
    return read_file(path, **hints)


def eats_memory(path: Path, **hints: Any) -> Any:
    hoard = []
    while True:
        hoard.append(bytearray(64 * 1024 * 1024))


def aborts(path: Path, **hints: Any) -> Any:
    os.abort()


def raises(path: Path, **hints: Any) -> Any:
    raise RuntimeError("Örnek: the reader fell over")


def lies(path: Path, **hints: Any) -> Any:
    """Says a passage reaches past the end of the text."""
    found = read_file(path, **hints)
    first = found.passages[0]
    return replace(found, passages=(replace(first, end_char=len(found.text) + 10),))


def tells(path: Path, **hints: Any) -> Any:
    """Reads for real, and puts what it could reach into the title: the environment it got,
    and whether a socket opened."""
    try:
        socket.create_connection(("127.0.0.1", 9), timeout=1)
        net = "open"
    except OSError as error:
        net = "refused" if "may not use the network" in str(error) else "other"
    found = read_file(path, **hints)
    return replace(found, title=f"env={sorted(os.environ)} net={net}")


def pid(path: Path, **hints: Any) -> Any:
    """Writes its process id next to the job, then hangs. For checking that it was killed."""
    Path(hints["name"]).write_text(str(os.getpid()), encoding="utf-8")
    time.sleep(600)


READERS = {f.__name__: f for f in (sleeps, slow, eats_memory, aborts, raises, lies, tells, pid)}

if __name__ == "__main__":
    sys.exit(main(sys.argv[2:], reader=READERS[sys.argv[1]]))
