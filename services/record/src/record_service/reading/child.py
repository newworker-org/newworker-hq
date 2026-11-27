"""The child process that reads one file. The runner starts it; nobody else does.

    python -I -X utf8 -m record_service.reading.child <job.json> <answer.json>

The job names the file and the limits. The child ties its life to the runner's, caps its
memory and the size of what it writes, shuts itself off from processes and the network, and
only then loads the reader and reads. It writes its answer to a file and exits. It gets no
settings from the runner's environment, so it holds no database address and no password, and
it opens no database connection.

What is closed off, said plainly (confine.py has the details):
  - The runner's death: on Linux the child is killed with it (PR_SET_PDEATHSIG).
  - Processes and programs: on Linux x86_64 and aarch64 a seccomp filter refuses fork, vfork,
    clone for a new process, and execve. This holds for a plain user and for root. The reader
    never starts a program, so nothing can outlive the read. Elsewhere there is no filter;
    the runner still kills the child's process group after every read.
  - Network: the same filter refuses socket() and socketpair() to all code, C libraries too.
    Python's own socket calls refuse as well, which is all there is on other systems. On the
    Cloudflare Container the network will be shut for the whole container too (task X1).
  - Other processes: the filter refuses ptrace and process_vm_readv/writev. The child still
    runs as the runner's own user and can read the files that user can. The runner hides its
    environment from it (PR_SET_DUMPABLE 0), which holds for a plain user, not for root.
  - Memory: RLIMIT_AS on Linux. On macOS the call is refused or not enforced, and on Windows
    there is no such call: there the child runs without a memory cap and says so on stderr.
  - What it writes: RLIMIT_FSIZE, the most an answer may be. A larger write fails, and the
    child says so by its exit code.
  - Time: the runner's kill timer. The child cannot stop it.
  - Core dumps: off, so a crash never writes the file's content to disk.

Exit codes: 0 an answer was written, 2 the job could not be read, 3 out of memory,
4 the answer was larger than the cap, 1 anything else (Python's own code for an error nobody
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

from .confine import die_with_parent, no_new_processes
from .wire import to_wire

EXIT_BAD_JOB = 2
EXIT_OUT_OF_MEMORY = 3
EXIT_TOO_LARGE = 4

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
        job_path, answer_path = (Path(a) for a in args)
        job = json.loads(job_path.read_text(encoding="utf-8"))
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

    if not die_with_parent(parent):
        print("the child does not die with the runner on this system", file=sys.stderr)
    if not cap_memory(memory):
        print("no memory cap on this system", file=sys.stderr)
    cap_files(file_bytes)
    shut_network()
    if not no_new_processes():
        print("no process and network filter on this system", file=sys.stderr)
    try:
        if reader is None:
            from ..reader import read_file

            reader = read_file
        result = reader(path, mime=mime, name=name, file_date=file_date)
        answer = json.dumps(to_wire(result), ensure_ascii=False)
        part = answer_path.with_name(answer_path.name + ".part")
        part.write_text(answer, encoding="utf-8")
        os.replace(part, answer_path)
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
