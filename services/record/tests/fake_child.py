"""The real child process, with a fake reader in place of read_file. Only for tests.

    python -I -X utf8 tests/fake_child.py <which> <job.json> <answer.json>

Everything around the reader is the real child: the memory cap, the filter, the network shut
off, the answer file. So the tests show what the runner does when a reader hangs, eats memory,
crashes or answers nonsense.

Three more act as a child taken over on a system without the filter. They skip the real
child's main() altogether:

    python -I -X utf8 tests/fake_child.py escapes|escapes_and_hangs|huge <job.json> <answer.json>
"""

import _socket
import json
import os
import socket
import subprocess
import sys
import threading
import time
from dataclasses import replace
from pathlib import Path
from typing import Any

from record_service.reader import read_file
from record_service.reading.child import main
from record_service.reading.wire import to_wire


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


def _try(what: Any) -> str:
    try:
        what()
    except OSError:
        return "refused"
    return "open"


def _fork() -> None:
    child = os.fork()
    if child == 0:
        os._exit(0)
    os.waitpid(child, 0)


def _thread() -> None:
    done = []
    worker = threading.Thread(target=lambda: done.append(1))
    worker.start()
    worker.join()
    if not done:
        raise OSError("the thread did not run")


def tries(path: Path, **hints: Any) -> Any:
    """Reads for real, and puts into the title what it could do past the Python patch."""
    found = read_file(path, **hints)
    seen = {
        "fork": _try(_fork),
        "program": _try(lambda: subprocess.run(["/bin/true"], check=True)),
        "spawn": _try(lambda: os.waitpid(os.posix_spawn("/bin/true", ["true"], {}), 0)),
        "socket": _try(lambda: _socket.socket(_socket.AF_INET, _socket.SOCK_STREAM).close()),
        "thread": _try(_thread),
    }
    return replace(found, title=" ".join(f"{k}={v}" for k, v in seen.items()))


READERS = {
    f.__name__: f for f in (sleeps, slow, eats_memory, aborts, raises, lies, tells, pid, tries)
}


def escapes(job_path: Path, answer_path: Path, hang: bool) -> int:
    """Starts a grandchild that leaves the process group and the session, and writes its pid
    to the file named by the job's name. Then answers well and ends, or hangs."""
    job = json.loads(job_path.read_text(encoding="utf-8"))
    marker = Path(job["name"])
    if os.fork() == 0:
        os.setsid()
        if os.fork() == 0:
            marker.write_text(str(os.getpid()), encoding="utf-8")
            time.sleep(600)
        os._exit(0)
    for _ in range(400):
        if marker.exists() and marker.read_text():
            break
        time.sleep(0.01)
    if hang:
        time.sleep(600)
    found = read_file(Path(job["path"]), name=marker.name)
    answer_path.write_text(json.dumps(to_wire(found), ensure_ascii=False), encoding="utf-8")
    return 0


def huge(job_path: Path, answer_path: Path) -> int:
    """An answer larger than any honest one, written with no cap."""
    job = json.loads(job_path.read_text(encoding="utf-8"))
    found = read_file(Path(job["path"]), name=job["name"])
    answer = to_wire(replace(found, title="Örnek " + "x" * 1_000_000))
    answer_path.write_text(json.dumps(answer, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    which, rest = sys.argv[1], sys.argv[2:]
    if which in ("escapes", "escapes_and_hangs"):
        sys.exit(escapes(Path(rest[0]), Path(rest[1]), hang=which == "escapes_and_hangs"))
    if which == "huge":
        sys.exit(huge(Path(rest[0]), Path(rest[1])))
    sys.exit(main(rest, reader=READERS[which]))
