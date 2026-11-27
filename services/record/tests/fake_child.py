"""The real child process, with a fake reader in place of read_file. Only for tests.

    python -I -X utf8 tests/fake_child.py <which> <job.json> <answer.json>

Everything around the reader is the real child: the memory cap, the filter, the network shut
off, the answer file. So the tests show what the runner does when a reader hangs, eats memory,
crashes or answers nonsense.

"unconfined" is the real child on a machine where the filter cannot be installed. Three more
act as a child taken over on a system without the filter. They skip the real
child's main() altogether:

    python -I -X utf8 tests/fake_child.py escapes|escapes_and_hangs|huge <job.json> <answer.json>
"""

import _socket
import ctypes
import errno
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
from record_service.reading import child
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
    """Only the fork itself is judged. Waiting for the new process is refused on its own (wait4
    is not on the list), and the runner reaps it."""
    if os.fork() == 0:
        os._exit(0)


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


_LIBC = ctypes.CDLL(None, use_errno=True)
_LIBC.syscall.restype = ctypes.c_long


def _call(number: int, *args: int) -> str:
    """A raw system call, past the C library and Python: "ok", or the error's name."""
    ctypes.set_errno(0)
    done = _LIBC.syscall(ctypes.c_long(number), *(ctypes.c_long(a) for a in args))
    return "ok" if done >= 0 else errno.errorcode.get(ctypes.get_errno(), "?")


def _execv() -> str:
    try:
        os.execv("/bin/true", ["true"])  # in place: if it worked, this child would be gone
    except OSError as error:
        return errno.errorcode.get(error.errno or 0, "?")
    return "ok"


def _status() -> dict[str, str]:
    with open("/proc/self/status", encoding="ascii") as file:
        rows = (row.partition(":") for row in file)
        return {k: v.strip() for k, _, v in rows if k.startswith(("Cap", "NoNew", "Seccomp"))}


def probes(path: Path, **hints: Any) -> Any:
    """Tries each call the filter has a rule for, on x86_64, and writes what came back to the
    file named by the name hint. Then reads for real. Nothing here harms the runner when the
    filter is missing: each call is one that fails or changes nothing on its own."""
    runner = os.getppid()
    seen = {
        "execve": _execv(),
        "clone3": _call(435, 0, 0),
        "ptrace": _call(101, 2, runner, 0, 0),  # PTRACE_PEEKDATA
        "process_vm_readv": _call(310, runner, 0, 0, 0, 0, 0),
        "process_vm_writev": _call(311, runner, 0, 0, 0, 0, 0),
        "io_uring_setup": _call(425, 1, 0),
        "io_uring_enter": _call(426, -1, 0, 0, 0, 0, 0),
        "io_uring_register": _call(427, -1, 0, 0, 0),
        "pidfd_open": _call(434, runner, 0),
        "pidfd_getfd": _call(438, -1, 0, 0),
        "socket": _call(41, 2, 1, 0),
        "connect": _call(42, -1, 0, 0),
        "kill_runner": _call(62, runner, 0),
        "kill_self": _call(62, os.getpid(), 0),
        "tgkill_runner": _call(234, runner, runner, 0),
        "prctl_pdeathsig": _call(157, 1, 0, 0, 0, 0),
        "ioctl_tcgets": _call(16, 0, 0x5401, 0),
        "ioctl_other": _call(16, 0, 0x541B, 0),  # FIONREAD
        "memfd_create": _call(319, 0, 0),
    }
    Path(hints["name"]).write_text(json.dumps({"calls": seen, "status": _status()}))
    return read_file(path, name="örnek.txt")


def _code(machine_code: bytes) -> Any:
    """Machine code put in executable memory, to be called as a function."""
    size = 4096
    _LIBC.mmap.restype = ctypes.c_void_p
    _LIBC.mmap.argtypes = [
        ctypes.c_void_p,
        ctypes.c_size_t,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_long,
    ]
    page = _LIBC.mmap(None, size, 7, 0x22, -1, 0)  # read, write, run; private, anonymous
    ctypes.memmove(page, machine_code, len(machine_code))
    return ctypes.CFUNCTYPE(ctypes.c_long)(page)


def old_abi(path: Path, **hints: Any) -> Any:
    """getpid through the 32-bit entry (int 0x80): another ABI. The child must die."""
    _code(b"\xb8\x14\x00\x00\x00\xcd\x80\xc3")()  # mov eax, 20; int 0x80; ret
    return read_file(path, **hints)


def x32(path: Path, **hints: Any) -> Any:
    """getpid with the x32 bit set. The child must die."""
    _call(0x40000000 | 39)
    return read_file(path, **hints)


def fds(path: Path, **hints: Any) -> Any:
    """Writes where each open file descriptor points, to the file named by the name hint."""
    links = {}
    for name in os.listdir("/proc/self/fd"):
        try:
            links[name] = os.readlink(f"/proc/self/fd/{name}")
        except OSError:
            continue
    shown = {k: v for k, v in links.items() if not v.startswith("/proc/")}  # listdir's own
    Path(hints["name"]).write_text(json.dumps(shown))
    return read_file(path, name="örnek.txt")


def no_sha(path: Path, **hints: Any) -> Any:
    return replace(read_file(path, **hints), sha256=None)


READERS = {
    f.__name__: f
    for f in (
        sleeps,
        slow,
        eats_memory,
        aborts,
        raises,
        lies,
        tells,
        pid,
        tries,
        probes,
        old_abi,
        x32,
        fds,
        no_sha,
    )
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
    if which == "unconfined":  # the filter cannot be installed: the child must not read
        child.allow_only_reading = lambda: False  # type: ignore[attr-defined]
        sys.exit(main(rest, reader=read_file))
    sys.exit(main(rest, reader=READERS[which]))
