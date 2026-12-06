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
  - Its own user. When the runner runs as root (the production container), the child turns
    itself into another user before anything else, while it still holds the rights to:
    become_user in confine.py. Each read has a user and group of its own, the number of its
    reading folder (isolate.READER_IDS), with no extra groups, for good. As that user it
    cannot read any other process's /proc/<pid>/environ or memory, so no setting of the
    runner's, or of a process that started it, and it cannot read the runner's own files.
    It reads the one file the runner copied for it into its reading folder, which only its
    own group may enter. So it cannot open another read's folder either: not one under way
    in another runner, and not one a killed runner left behind. It still reads what every
    user may read: the code it runs, and the system's own world-readable files. If it
    cannot change user, it does not read (exit 5).
  - Said plainly, what still holds on a laptop, where the runner runs as a plain user: the
    child is that same user. It can read every file that user can read, the store with other
    Brains' raw copies included, and the environment of every process of that user that is
    not hidden: the shell, `pnpm` and `uv run` that started the runner each keep their own
    copy of RECORD_DATABASE_URL and the R2_* settings when those were exported there, and the
    child can read them. The runner hides its own environment and memory (PR_SET_DUMPABLE 0,
    first thing at start), takes the secrets out of its environment once read
    (forget_environment), and says so in its log when a process above it holds them. In
    production it refuses to start then: the container must start it with exec, as its first
    process (docs/deploy.md, step 9).
  - Memory: RLIMIT_AS on Linux. On macOS the call is refused or not enforced, and on Windows
    there is no such call: there the child runs without a memory cap and says so on stderr.
  - What it writes: RLIMIT_FSIZE, the most an answer may be. A larger write fails, and the
    child says so by its exit code.
  - Time: the runner's kill timer. The child cannot stop it.
  - Core dumps: off, so a crash never writes the file's content to disk.
  - Elsewhere than Linux: no filter, no capability drop, no tie to the runner's death. The
    child reads anyway, and says so on stderr; the runner says so when it starts.

Exit codes: 0 an answer was written, 2 the job could not be read, 3 out of memory,
4 the answer was larger than the cap, 5 the child could not be closed off on Linux (or could
not become its own user), so it did not read, 6 the child's user cannot load the reader's code,
1 anything else (Python's own code for an error nobody caught).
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

from .confine import (
    LINUX,
    allow_only_reading,
    become_user,
    die_with_parent,
    drop_bounding_set,
    drop_capabilities,
)
from .wire import to_count_wire, to_wire

EXIT_BAD_JOB = 2
EXIT_OUT_OF_MEMORY = 3
EXIT_TOO_LARGE = 4
EXIT_NOT_CLOSED_OFF = 5
EXIT_READER_UNREADABLE = 6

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


def main(
    argv: list[str] | None = None,
    reader: Reader | None = None,
    counter: Reader | None = None,
) -> int:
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
        web = job.get("web") is True
        count_only = job.get("count_only") is True
        given_pages = job.get("pages")
        pages = None if given_pages is None else (int(given_pages[0]), int(given_pages[1]))
        if pages is not None and not 1 <= pages[0] <= pages[1]:
            raise ValueError("the page range is not a range")
        file_date = date.fromisoformat(job["file_date"]) if job.get("file_date") else None
        given = job.get("user")
        user = None if given is None else (int(given[0]), int(given[1]))
    except (ValueError, KeyError, TypeError, OSError, IndexError) as error:
        print(f"the job could not be read: {type(error).__name__}", file=sys.stderr)
        return EXIT_BAD_JOB

    if user is not None:
        uid, gid = user
        # First, while this process still holds the rights to: the bounding set, then the user.
        # Changing user clears the tie to the runner's death, so that is set after.
        drop_bounding_set()
        if not become_user(uid, gid):
            print("the child could not become its own user, so it did not read", file=sys.stderr)
            return EXIT_NOT_CLOSED_OFF
        if reader is None:
            try:
                from ..reader import count_pages, read_file

                reader = read_file
                counter = counter or count_pages
            except (ImportError, OSError) as error:
                print(
                    f"user {uid} cannot load the reader's code ({type(error).__name__}): "
                    "the code must be readable by that user",
                    file=sys.stderr,
                )
                return EXIT_READER_UNREADABLE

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
            from ..reader import count_pages, read_file

            reader = read_file
            counter = counter or count_pages
        if count_only:
            # Only the hash, the kind and the page count: no text is read.
            if counter is None:
                from ..reader import count_pages

                counter = count_pages
            answer = json.dumps(to_count_wire(counter(path, mime=mime, name=name)))
        else:
            # Only a fetched page asks for its main text, and only a range of a long PDF for
            # its pages: a reader that does not know them is not asked.
            extra: dict[str, Any] = {}
            if web:
                extra["web"] = True
            if pages is not None:
                extra["pages"] = pages
            result = reader(path, mime=mime, name=name, file_date=file_date, **extra)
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
