"""The child process that reads one file. The runner starts it; nobody else does.

    python -I -X utf8 -m record_service.reading.child <job.json> <answer fd>

The job names the file and the limits. The child ties its life to the runner's, caps its
memory and the size of what it writes, shuts itself off from processes and the network, and
only then loads the reader and reads. It writes its answer to the file descriptor the runner
opened for it, and exits. It opens no file for writing. It gets no settings from the
runner's environment, so it holds no database address and no password, and it opens no
database connection.

What is closed off, said plainly (confine.py has the details):
  - The runner's death: on Linux the child is killed with it (PR_SET_PDEATHSIG).
  - Rights: on Linux the child gives up every capability, so a child running as root has no
    more rights over other processes than a plain user, and gains none back (no new privs).
  - System calls: on Linux x86_64 and aarch64 a seccomp allow-list. Only the calls a read
    needs work. So the child cannot start a process or a program, open a socket (C code and
    io_uring included), look into or take from another process (ptrace, process_vm_*,
    pidfd_*), signal any process but itself (also not through fcntl's F_SETOWN with F_NOTIFY
    or F_SETLEASE: fcntl takes only the commands a read uses), or undo the line above about
    the runner's death.
    This holds for a plain user and for root.
  - Writing files: on Linux the same filter lets openat open a file only to read it, and
    rename, link, remove, make a folder, change modes and cut a file are all refused. The
    child writes only to the two files the runner opened for it, its stderr and its answer.
    So it cannot plant a file (a .pth start-up file, a changed module) that a later child
    or the runner would run. Elsewhere than Linux there is no such limit.
  - Fail closed: on Linux, when any of the three above cannot be set, the child does not read
    the file. It exits with its own code and the record says why.
  - Its runner's open files: the child is a new program, started with only /dev/null, its
    stderr file and its answer file. It holds no database connection and no other file of
    the runner's.
  - Network: Python's own socket calls refuse too. That is all there is on other systems.
  - Reading files stays open. The child runs as the runner's own user and can read every
    file that user can read. That includes the raw copies of other Brains' files in the
    store, which a hostile file's reader could hand back as passages of this Brain. The
    filter does not stop this. Running the reader as another user that sees only its one
    file (X1, the reader container) does. The runner hides its own environment and memory
    from the child (PR_SET_DUMPABLE 0).
  - Memory: RLIMIT_AS on Linux. On macOS the call is refused or not enforced, and on Windows
    there is no such call: there the child runs without a memory cap and says so on stderr.
  - What it writes: RLIMIT_FSIZE, the most an answer may be. A larger write fails, and the
    child says so by its exit code.
  - Time: the runner's kill timer. The child cannot stop it.
  - Core dumps: off, so a crash never writes the file's content to disk.
  - Elsewhere than Linux: no filter, no capability drop, no tie to the runner's death. The
    child reads anyway, and says so on stderr; the runner says so when it starts.

Exit codes: 0 an answer was written, 2 the job could not be read, 3 out of memory,
4 the answer was larger than the cap, 5 the child could not be closed off on Linux, so it did
not read, 1 anything else (Python's own code for an error nobody
caught).
"""

import errno
import json
import os
import socket
import sys
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

from .confine import LINUX, allow_only_reading, die_with_parent, drop_capabilities
from .wire import to_wire

EXIT_BAD_JOB = 2
EXIT_OUT_OF_MEMORY = 3
EXIT_TOO_LARGE = 4
EXIT_NOT_CLOSED_OFF = 5

Reader = Callable[..., Any]


def cap_files(limit: int) -> None:
    """No file this process writes may grow past `limit` bytes. Where the call exists."""
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
    except (ImportError, ValueError, OSError, AttributeError):
        pass


def cap_memory(limit: int) -> bool:
    """Caps this process's address space. False when this system cannot."""
    try:
        import resource
    except ImportError:  # Windows
        return False
    try:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    except (ValueError, OSError):
        pass
    try:
        _, hard = resource.getrlimit(resource.RLIMIT_AS)
        if hard != resource.RLIM_INFINITY:
            limit = min(limit, hard)
        resource.setrlimit(resource.RLIMIT_AS, (limit, hard))
    except (ValueError, OSError, AttributeError):
        return False
    return sys.platform.startswith("linux")


def shut_network() -> None:
    """Every socket call from Python code in this process fails from here on."""

    def refuse(*args: object, **kwargs: object) -> Any:
        raise OSError("the reader may not use the network")

    socket.socket.__init__ = refuse  # type: ignore[method-assign]
    socket.create_connection = refuse
    socket.getaddrinfo = refuse
    socket.socketpair = refuse


def main(argv: list[str] | None = None, reader: Reader | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    try:
        job_arg, answer_arg = args
        job = json.loads(Path(job_arg).read_text(encoding="utf-8"))
        answer_fd = int(answer_arg)
        os.fstat(answer_fd)  # it must be open
        path = Path(job["path"])
        memory = int(job["memory_bytes"])
        file_bytes = int(job["file_bytes"])
        parent = int(job["parent_pid"])
        mime = job.get("mime")
        name = job.get("name")
        file_date = date.fromisoformat(job["file_date"]) if job.get("file_date") else None
    except (ValueError, KeyError, TypeError, OSError) as error:
        print(f"the job could not be read: {type(error).__name__}", file=sys.stderr)
        return EXIT_BAD_JOB

    closed_off = die_with_parent(parent)
    if not cap_memory(memory):
        print("no memory cap on this system", file=sys.stderr)
    cap_files(file_bytes)
    shut_network()
    closed_off = drop_capabilities() and closed_off
    closed_off = allow_only_reading() and closed_off
    if not closed_off:
        if LINUX:
            print("the child could not be closed off, so it did not read", file=sys.stderr)
            return EXIT_NOT_CLOSED_OFF
        print("this system cannot close the child off: it reads unconfined", file=sys.stderr)
    try:
        if reader is None:
            from ..reader import read_file

            reader = read_file
        result = reader(path, mime=mime, name=name, file_date=file_date)
        answer = json.dumps(to_wire(result), ensure_ascii=False)
        with open(answer_fd, "w", encoding="utf-8") as out:  # an fd: no file is opened
            out.write(answer)
    except MemoryError:
        # Nothing more is allocated here: the message is a constant.
        os.write(2, b"out of memory\n")
        return EXIT_OUT_OF_MEMORY
    except OSError as error:
        if error.errno != errno.EFBIG:
            raise
        print("the answer was larger than the cap", file=sys.stderr)
        return EXIT_TOO_LARGE
    return 0


if __name__ == "__main__":
    sys.exit(main())
