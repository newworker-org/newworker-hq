"""The real child process, with a fake reader in place of read_file. Only for tests.

    python -I -X utf8 tests/fake_child.py <which> <job.json> <answer fd>

Everything around the reader is the real child: the memory cap, the filter, the network shut
off, the answer file. So the tests show what the runner does when a reader hangs, eats memory,
crashes or answers nonsense.

"unconfined" is the real child on a machine where the filter cannot be installed,
"keeps_a_capability" one where the capability drop leaves one, and "no_death_tie" one where
the child cannot be tied to the runner's death. Three more
act as a child taken over on a system without the filter. They skip the real
child's main() altogether:

    python -I -X utf8 tests/fake_child.py escapes|escapes_and_hangs|huge <job.json> <answer fd>

Under the filter a reader cannot write a file of its own. So a fake reader that has something
to tell the test puts it in its answer (the title, or the notes on what was left out), or on
stderr while it hangs.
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
from record_service.reading import child, confine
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


def spies(path: Path, **hints: Any) -> Any:
    """The reviewer's attack: reads every /proc/<pid>/environ it can and names the processes
    that hold an R2 secret, then tries to open the file named in `name`, which belongs to the
    runner. Reads for real, and puts all of it into the title."""
    found = []
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/environ", "rb") as file:
                if b"R2_SECRET_ACCESS_KEY=" in file.read():
                    found.append(int(entry))
        except OSError:
            continue
    try:
        with open(str(hints.get("name")), "rb"):
            private = "open"
    except OSError:
        private = "refused"
    result = read_file(path, mime=hints.get("mime"))
    return replace(
        result, title=f"found={sorted(found)} uid={os.getuid()} gid={os.getgid()} private={private}"
    )


def _opens(what: Any) -> str:
    try:
        what()
    except OSError as error:
        return errno.errorcode.get(error.errno or 0, "?")
    return "open"


def peeks(path: Path, **hints: Any) -> Any:
    """The round-2 review's attack on the reading folders: tries to list another read's
    folder, named by the name hint, and to open the copy in it. Says the mode and group of its
    own folder and copy too. Reads for real, and puts all of it into the title."""
    other = Path(str(hints.get("name")))
    room, copy = path.parent.stat(), path.stat()
    seen = {
        "uid": str(os.getuid()),
        "gid": str(os.getgid()),
        "own": f"{room.st_mode & 0o777:o}:{room.st_gid}",
        "copy": f"{copy.st_mode & 0o777:o}:{copy.st_gid}",
        "other_list": _opens(lambda: os.listdir(other)),
        "other_file": _opens(lambda: open(other / "file.txt", "rb").close()),
    }
    found = read_file(path, mime=hints.get("mime"))
    return replace(found, title=" ".join(f"{k}={v}" for k, v in seen.items()))


def pid(path: Path, **hints: Any) -> Any:
    """Says its process id on stderr, then hangs. For checking that it was killed."""
    os.write(2, f"pid={os.getpid()}\n".encode())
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


def _call(number: int, *args: int | bytes) -> str:
    """A raw system call, past the C library and Python: "ok", or the error's name. A bytes
    argument is passed as a C string (a path)."""
    ctypes.set_errno(0)
    done = _LIBC.syscall(
        ctypes.c_long(number),
        *(ctypes.c_char_p(a) if isinstance(a, bytes) else ctypes.c_long(a) for a in args),
    )
    return "ok" if done >= 0 else errno.errorcode.get(ctypes.get_errno(), "?")


def _runner() -> int:
    """The runner's pid, from the job (getppid is not on the list: under the filter it
    answers -1)."""
    job = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    return int(job["parent_pid"])


_AT_FDCWD = -100


def _writes(folder: Path) -> dict[str, str]:
    """Each way to write, make, move or remove a file, tried outside the reading folder, in
    `folder`. `folder` holds a file "örnek-var.txt" and a folder "örnek-klasör". Nothing here
    harms the test when the filter is missing: the test removes what was made."""
    new = bytes(folder / "örnek-yeni.pth")
    there = bytes(folder / "örnek-var.txt")
    other = bytes(folder / "örnek-taşındı.txt")
    room = bytes(folder / "örnek-klasör")
    return {
        "openat_write": _call(257, _AT_FDCWD, there, os.O_WRONLY, 0),
        "openat_create": _call(257, _AT_FDCWD, new, os.O_RDONLY | os.O_CREAT, 0o600),
        "openat_readwrite": _call(257, _AT_FDCWD, there, os.O_RDWR, 0),
        "openat_truncate": _call(257, _AT_FDCWD, there, os.O_RDONLY | os.O_TRUNC, 0),
        "openat_append": _call(257, _AT_FDCWD, there, os.O_RDONLY | os.O_APPEND, 0),
        "openat_tmpfile": _call(257, _AT_FDCWD, room, os.O_TMPFILE | os.O_WRONLY, 0o600),
        # O_TMPFILE alone: the kernel would say EINVAL, so EPERM is the filter's own answer.
        "openat_tmpfile_alone": _call(257, _AT_FDCWD, room, os.O_TMPFILE, 0o600),
        "openat_read": _call(257, _AT_FDCWD, there, os.O_RDONLY | os.O_CLOEXEC, 0),
        "open": _call(2, new, os.O_WRONLY | os.O_CREAT, 0o600),
        "creat": _call(85, new, 0o600),
        "openat2": _call(437, _AT_FDCWD, there, 0, 0),
        "rename": _call(82, there, other),
        "renameat": _call(264, _AT_FDCWD, there, _AT_FDCWD, other),
        "renameat2": _call(316, _AT_FDCWD, there, _AT_FDCWD, other, 0),
        "unlink": _call(87, there),
        "unlinkat": _call(263, _AT_FDCWD, there, 0),
        "rmdir": _call(84, room),
        "mkdir": _call(83, bytes(folder / "örnek-yeni-klasör"), 0o700),
        "mkdirat": _call(258, _AT_FDCWD, bytes(folder / "örnek-yeni-klasör"), 0o700),
        "link": _call(86, there, other),
        "linkat": _call(265, _AT_FDCWD, there, _AT_FDCWD, other, 0),
        "symlink": _call(88, there, other),
        "symlinkat": _call(266, there, _AT_FDCWD, other),
        "chmod": _call(90, there, 0o777),
        "fchmodat": _call(268, _AT_FDCWD, there, 0o777),
        "truncate": _call(76, there, 0),
        "mknod": _call(133, new, 0o100600, 0),
    }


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


# fcntl commands, x86_64 and aarch64 alike.
F_DUPFD, F_GETFD, F_SETFD, F_GETFL, F_SETFL = 0, 1, 2, 3, 4
F_GETLK, F_SETLK, F_SETLKW, F_SETOWN, F_GETOWN, F_SETSIG, F_GETSIG = 5, 6, 7, 8, 9, 10, 11
F_SETOWN_EX, F_GETOWN_EX, F_OFD_GETLK, F_OFD_SETLK, F_OFD_SETLKW = 15, 16, 36, 37, 38
F_SETLEASE, F_GETLEASE, F_NOTIFY, F_DUPFD_CLOEXEC = 1024, 1025, 1026, 1030
F_SETPIPE_SZ, F_GETPIPE_SZ, F_ADD_SEALS, F_GET_SEALS = 1031, 1032, 1033, 1034
F_RDLCK = 0
DN_MODIFY, DN_CREATE, DN_MULTISHOT = 0x2, 0x4, 0x80000000


def _fcntls(folder: Path, file: Path) -> dict[str, str]:
    """Each fcntl command, on a folder or a file the child opened to read. Owner and signal
    name this process itself, so nothing here can reach another process."""
    me = os.getpid()
    room = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    there = os.open(file, os.O_RDONLY)
    lock = ctypes.create_string_buffer(32)  # struct flock: F_RDLCK, whole file
    seen = {
        "fcntl_dupfd": _call(72, there, F_DUPFD, 10),
        "fcntl_getfd": _call(72, there, F_GETFD, 0),
        "fcntl_setfd": _call(72, there, F_SETFD, 1),
        "fcntl_getfl": _call(72, there, F_GETFL, 0),
        "fcntl_dupfd_cloexec": _call(72, there, F_DUPFD_CLOEXEC, 10),
        "fcntl_setfl": _call(72, there, F_SETFL, os.O_NONBLOCK),
        "fcntl_getlk": _call(72, there, F_GETLK, ctypes.addressof(lock)),
        "fcntl_setlk": _call(72, there, F_SETLK, ctypes.addressof(lock)),
        "fcntl_setlkw": _call(72, there, F_SETLKW, ctypes.addressof(lock)),
        "fcntl_ofd_getlk": _call(72, there, F_OFD_GETLK, ctypes.addressof(lock)),
        "fcntl_ofd_setlk": _call(72, there, F_OFD_SETLK, ctypes.addressof(lock)),
        "fcntl_ofd_setlkw": _call(72, there, F_OFD_SETLKW, ctypes.addressof(lock)),
        "fcntl_setown": _call(72, room, F_SETOWN, me),
        "fcntl_getown": _call(72, room, F_GETOWN, 0),
        "fcntl_setown_ex": _call(72, room, F_SETOWN_EX, 0),
        "fcntl_getown_ex": _call(72, room, F_GETOWN_EX, 0),
        "fcntl_setsig": _call(72, room, F_SETSIG, 0),
        "fcntl_getsig": _call(72, room, F_GETSIG, 0),
        "fcntl_notify": _call(72, room, F_NOTIFY, DN_CREATE),
        "fcntl_setlease": _call(72, there, F_SETLEASE, F_RDLCK),
        "fcntl_getlease": _call(72, there, F_GETLEASE, 0),
        "fcntl_setpipe_sz": _call(72, there, F_SETPIPE_SZ, 4096),
        "fcntl_getpipe_sz": _call(72, there, F_GETPIPE_SZ, 0),
        "fcntl_add_seals": _call(72, there, F_ADD_SEALS, 1),
        "fcntl_get_seals": _call(72, there, F_GET_SEALS, 0),
    }
    os.close(room)
    os.close(there)
    return seen


def signals(path: Path, **hints: Any) -> Any:
    """The round-4 review's attack: asks the kernel to send SIGKILL to the process named by
    the name hint when something is made in the folder of `path` (dnotify), or when `path`
    is opened for writing (a lease). Then waits two seconds, while the test does both."""
    target = int(hints["name"])
    room = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    there = os.open(path, os.O_RDONLY)
    seen = {
        "dnotify_setown": _call(72, room, F_SETOWN, target),
        "dnotify_setsig": _call(72, room, F_SETSIG, 9),
        "dnotify_notify": _call(72, room, F_NOTIFY, DN_CREATE | DN_MODIFY | DN_MULTISHOT),
        "lease_setown": _call(72, there, F_SETOWN, target),
        "lease_setsig": _call(72, there, F_SETSIG, 9),
        "lease_setlease": _call(72, there, F_SETLEASE, F_RDLCK),
    }
    os.write(2, b"armed\n")
    time.sleep(2)
    found = read_file(path, name="örnek.txt")
    return replace(found, title=" ".join(f"{k}={v}" for k, v in seen.items()))


def probes(path: Path, **hints: Any) -> Any:
    """Tries each call the filter has a rule for, on x86_64, and writes what came back to the
    file named by the name hint. Then reads for real. Nothing here harms the runner when the
    filter is missing: each call is one that fails or changes nothing on its own."""
    runner = _runner()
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
        **_writes(path.parent),
        **_fcntls(path.parent, path.parent / "örnek-var.txt"),
    }
    found = read_file(path, name="örnek.txt")
    told = {"runner": runner, "calls": seen, "status": _status()}
    return replace(found, cut=tuple(json.dumps(told[k]) for k in ("runner", "calls", "status")))


def plants(path: Path, **hints: Any) -> Any:
    """The review's attack: a start-up file (.pth) in the venv's site-packages, which every
    later Python of this venv would run. Here its one line is a comment, so it runs nothing."""
    target = Path(next(p for p in sys.path if p.endswith("site-packages"))) / hints["name"]
    try:
        with open(target, "w", encoding="utf-8") as file:
            file.write("# Örnek: planted by a reading child\n")
        planted = "open"
    except OSError:
        planted = "refused"
    return replace(read_file(path, name="örnek.txt"), title=f"plant={planted}")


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
    return replace(read_file(path, name="örnek.txt"), cut=(json.dumps(shown),))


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
        spies,
        peeks,
        pid,
        tries,
        probes,
        plants,
        signals,
        old_abi,
        x32,
        fds,
        no_sha,
    )
}


def _answer(fd: int, answer: dict[str, Any]) -> None:
    with open(fd, "w", encoding="utf-8") as out:
        out.write(json.dumps(answer, ensure_ascii=False))


def escapes(job_path: Path, answer_fd: int, hang: bool) -> int:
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
    _answer(answer_fd, to_wire(found))
    return 0


def huge(job_path: Path, answer_fd: int) -> int:
    """An answer larger than any honest one, written with no cap."""
    job = json.loads(job_path.read_text(encoding="utf-8"))
    found = read_file(Path(job["path"]), name=job["name"])
    _answer(answer_fd, to_wire(replace(found, title="Örnek " + "x" * 1_000_000)))
    return 0


if __name__ == "__main__":
    which, rest = sys.argv[1], sys.argv[2:]
    if which in ("escapes", "escapes_and_hangs"):
        sys.exit(escapes(Path(rest[0]), int(rest[1]), hang=which == "escapes_and_hangs"))
    if which == "huge":
        sys.exit(huge(Path(rest[0]), int(rest[1])))
    if which == "unconfined":  # the filter cannot be installed: the child must not read
        child.allow_only_reading = lambda: False  # type: ignore[attr-defined]
        sys.exit(main(rest, reader=read_file))
    if which == "keeps_a_capability":  # the drop leaves CAP_SYS_ADMIN: the child must not read
        confine.capabilities_left = lambda: 1 << 21
        sys.exit(main(rest, reader=read_file))
    if which == "cannot_switch":  # the user cannot be changed: the child must not read
        child.become_user = lambda uid, gid: False  # type: ignore[attr-defined]
        sys.exit(main(rest, reader=read_file))
    if which == "no_death_tie":  # PR_SET_PDEATHSIG cannot be set: the child must not read
        child.die_with_parent = lambda parent_pid, signal_number=9: False  # type: ignore[attr-defined]
        sys.exit(main(rest, reader=read_file))
    sys.exit(main(rest, reader=READERS[which]))
