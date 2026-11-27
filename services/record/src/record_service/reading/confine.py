"""Linux calls that close the reading child off, and that let the runner clear up after it.

In the child, before the reader is loaded, in this order:
  - die_with_parent: the kernel kills the child when the runner dies, even by SIGKILL
    (PR_SET_PDEATHSIG). A child whose runner is already gone stops at once.
  - drop_capabilities: the child gives up every capability, from all its sets and from the
    bounding set. A child that runs as root then has no more rights over other processes
    than a plain user: it cannot open the runner (which is not dumpable) or take its files.
  - allow_only_reading: PR_SET_NO_NEW_PRIVS, then a seccomp filter that is an allow-list:
    the system calls a read needs, and nothing else. Every other call fails with EPERM.
    So the child cannot start a process or a program, open a socket (also not through
    io_uring), look into or take from another process (ptrace, process_vm_*, pidfd_*),
    signal any process but itself, or undo PR_SET_PDEATHSIG (prctl is not on the list).
    fcntl works only to copy a descriptor or to read and set its close-on-exec bit, so the
    child cannot have the kernel signal another process for it (F_SETOWN with F_NOTIFY or
    F_SETLEASE), and cannot lock a file. ioctl works only to ask "is this a terminal?".
    It cannot write, make, empty, move, link or remove a file: openat works only without
    any flag that writes (O_WRONLY, O_RDWR, O_CREAT, O_TRUNC, O_APPEND, O_TMPFILE), and the
    calls that rename, link, remove, make a folder, change modes or cut a file are not on the
    list. It writes only to the two files the runner opened for it: its stderr and its
    answer. So nothing it plants can run in a later child or in the runner.
    It can still read every file its user can read. That includes other Brains' raw copies
    in the store, which a hostile file's reader could return as passages of this Brain.
    Running the reader as another user that sees only its one file closes that (X1).
    With R2 (production) the store is not on this disk at all: the runner downloads only
    the one file for this read, to a private folder, and removes it after (r2.py).
    Threads still work. A call made through another ABI (32-bit int 0x80, x32 numbers)
    kills the child. The call needs no rights: it works for a plain user and for root.

The list was made on Linux x86_64 by tracing the child with strace while it read text,
Markdown, CSV, HTML, PDF (plain, encrypted and broken), docx, xlsx, pptx, a zip, a picture,
an empty file and random bytes, plus the calls Python makes to end, to abort and to run a
thread. The aarch64 numbers are the kernel's generic ones for the same calls. They were not
run on an aarch64 machine. If one is missing there, a read fails; it never runs open.

Elsewhere than Linux each of these does nothing and says so by its return value. On Linux,
the child refuses to read when any of them fails (child.py).

In the runner:
  - keep_only_capabilities: a runner that runs as root (the container) keeps only the four
    rights it uses, RUNNER_CAPABILITIES, and gives up every other one, from all its sets and
    from the bounding set, so no program it starts can gain one back.
  - become_subreaper: anything the child started, and that outlived it, comes back to the
    runner instead of to init (PR_SET_CHILD_SUBREAPER). So the runner can find it.
  - hide_from_same_user: other processes of the runner's user can no longer read the
    runner's environment or memory under /proc (PR_SET_DUMPABLE 0). This holds against a
    plain user, and against a root process with no capabilities, such as the child.
  - orphans: the runner's own child processes, read from /proc.
"""

import ctypes
import os
import platform
import struct
import sys
from dataclasses import dataclass

LINUX = sys.platform.startswith("linux")

_PR_SET_PDEATHSIG = 1
_PR_SET_DUMPABLE = 4
_PR_SET_SECCOMP = 22
_PR_CAPBSET_DROP = 24
_PR_SET_CHILD_SUBREAPER = 36
_PR_SET_NO_NEW_PRIVS = 38
_PR_CAP_AMBIENT = 47
_PR_CAP_AMBIENT_CLEAR_ALL = 4
_SECCOMP_MODE_FILTER = 2
_CAP_VERSION_3 = 0x20080522

_RET_ALLOW = 0x7FFF0000
_RET_KILL_PROCESS = 0x80000000
_RET_ERRNO = 0x00050000
_EPERM = 1
_ENOSYS = 38
_CLONE_THREAD = 0x00010000
_TCGETS = 0x5401
_X32_BIT = 0x40000000
# The fcntl commands a read uses, the same on x86_64 and aarch64: F_DUPFD, F_GETFD, F_SETFD,
# F_GETFL and F_DUPFD_CLOEXEC. They only copy a descriptor or read and set its close-on-exec
# bit. Every other command is refused: F_SETOWN, F_SETOWN_EX and F_SETSIG, which with
# F_NOTIFY or F_SETLEASE would have the kernel send a signal of the child's choice to another
# process; the locks (F_SETLK*, F_OFD_SETLK*); and F_SETFL, which a trace of every format
# never used, and which could only switch on O_ASYNC or O_NONBLOCK.
_FCNTL_COMMANDS = (0, 1, 2, 3, 1030)
# openat flags that write, make or empty a file (the same on x86_64 and aarch64): O_WRONLY,
# O_RDWR, O_CREAT, O_TRUNC, O_APPEND and __O_TMPFILE (O_TMPFILE without O_DIRECTORY).
_WRITE_FLAGS = 0o1 | 0o2 | 0o100 | 0o1000 | 0o2000 | 0o20000000

# BPF: load a word, jump if equal, jump if any bit set, jump if greater or equal, return.
# A jump only goes forward.
_LD_ABS = 0x20
_JEQ = 0x15
_JSET = 0x45
_JGE = 0x35
_RET = 0x06

# Offsets in struct seccomp_data: nr, arch, then each argument's low 32-bit word. The kernel
# reads pid, signal and ioctl numbers as 32-bit values, so the low word is the whole value.
_NR = 0
_ARCH = 4


def _arg(n: int) -> int:
    return 16 + 8 * n


# The calls a read needs, by name: (x86_64 number, aarch64 number or None).
ALLOWED: dict[str, tuple[int, int | None]] = {
    "read": (0, 63),
    "write": (1, 64),
    "close": (3, 57),
    "stat": (4, None),
    "fstat": (5, 80),
    "lstat": (6, None),
    "lseek": (8, 62),
    "mmap": (9, 222),
    "mprotect": (10, 226),
    "munmap": (11, 215),
    "brk": (12, 214),
    "rt_sigaction": (13, 134),
    "rt_sigprocmask": (14, 135),
    "rt_sigreturn": (15, 139),
    "pread64": (17, 67),
    "readv": (19, 65),
    "writev": (20, 66),
    "access": (21, None),
    "sched_yield": (24, 124),
    "mremap": (25, 216),
    "madvise": (28, 233),
    "nanosleep": (35, 101),
    "getpid": (39, 172),
    "exit": (60, 93),
    "uname": (63, 160),
    "getcwd": (79, 17),
    "readlink": (89, None),
    "gettimeofday": (96, 169),
    "getrusage": (98, 165),
    "sysinfo": (99, 179),
    "getuid": (102, 174),
    "getgid": (104, 176),
    "geteuid": (107, 175),
    "getegid": (108, 177),
    "sigaltstack": (131, 132),
    "gettid": (186, 178),
    "futex": (202, 98),
    "sched_getaffinity": (204, 123),
    "getdents64": (217, 61),
    "clock_gettime": (228, 113),
    "clock_getres": (229, 114),
    "clock_nanosleep": (230, 115),
    "exit_group": (231, 94),
    "newfstatat": (262, 79),
    "readlinkat": (267, 78),
    "faccessat": (269, 48),
    "set_robust_list": (273, 99),
    "getrandom": (318, 278),
    "statx": (332, 291),
    "rseq": (334, 293),
    "faccessat2": (439, 439),
}

# Calls allowed only with some arguments: (x86_64 number, aarch64 number).
_CLONE = (56, 220)  # only for a thread (CLONE_THREAD)
_CLONE3 = (435, 435)  # its flags are in memory a filter cannot read: "not there" (ENOSYS)
_KILL = (62, 129)  # only to this process itself
_TGKILL = (234, 131)  # only within this process itself (abort() uses it)
_IOCTL = (16, 29)  # only TCGETS, the question "is this a terminal?"
_FCNTL = (72, 25)  # only the commands in _FCNTL_COMMANDS (no fcntl64: that is 32-bit only)
_OPENAT = (257, 56)  # only to read: none of the flags in _WRITE_FLAGS

_AUDIT_ARCH = {"x86_64": 0xC000003E, "aarch64": 0xC00000B7}
_CAPSET = {"x86_64": 126, "aarch64": 91}


@dataclass(frozen=True, slots=True)
class _Op:
    code: int
    k: int
    yes: str | int = 0  # a label, or how many to skip
    no: str | int = 0


def _assemble(program: list[_Op | str]) -> bytes:
    """Turns ops and labels into BPF, working out each jump from its label."""
    where: dict[str, int] = {}
    ops: list[_Op] = []
    for item in program:
        if isinstance(item, str):
            where[item] = len(ops)
        else:
            ops.append(item)
    out = []
    for index, op in enumerate(ops):

        def jump(to: str | int, index: int = index) -> int:
            skip = to if isinstance(to, int) else where[to] - index - 1
            if not 0 <= skip <= 255:
                raise ValueError("a jump in the filter is too long")
            return skip

        out.append(struct.pack("=HBBI", op.code, jump(op.yes), jump(op.no), op.k))
    return b"".join(out)


def _filter(machine: str, own_pid: int) -> bytes:
    """The allow-list for `machine`, for the process `own_pid`."""
    slot = 0 if machine == "x86_64" else 1
    allowed = sorted(n for pair in ALLOWED.values() if (n := pair[slot]) is not None)
    program: list[_Op | str] = [
        _Op(_LD_ABS, _ARCH),
        _Op(_JEQ, _AUDIT_ARCH[machine], yes=1),
        _Op(_RET, _RET_KILL_PROCESS),  # another ABI: never ours
        _Op(_LD_ABS, _NR),
    ]
    if machine == "x86_64":
        program += [_Op(_JGE, _X32_BIT, yes="kill")]
    program += [
        _Op(_JEQ, _CLONE[slot], yes="clone"),
        _Op(_JEQ, _CLONE3[slot], yes="enosys"),
        _Op(_JEQ, _KILL[slot], yes="first_arg_is_us"),
        _Op(_JEQ, _TGKILL[slot], yes="first_arg_is_us"),
        _Op(_JEQ, _IOCTL[slot], yes="ioctl"),
        _Op(_JEQ, _FCNTL[slot], yes="fcntl"),
        _Op(_JEQ, _OPENAT[slot], yes="openat"),
    ]
    program += [_Op(_JEQ, number, yes="allow") for number in allowed]
    program += [
        _Op(_RET, _RET_ERRNO | _EPERM),  # not on the list
        "clone",
        _Op(_LD_ABS, _arg(0)),
        _Op(_JSET, _CLONE_THREAD, yes="allow", no="refuse"),
        "first_arg_is_us",
        _Op(_LD_ABS, _arg(0)),
        _Op(_JEQ, own_pid, yes="allow", no="refuse"),
        "ioctl",
        _Op(_LD_ABS, _arg(1)),
        _Op(_JEQ, _TCGETS, yes="allow", no="refuse"),
        "fcntl",
        _Op(_LD_ABS, _arg(1)),
        *(_Op(_JEQ, command, yes="allow") for command in _FCNTL_COMMANDS[:-1]),
        _Op(_JEQ, _FCNTL_COMMANDS[-1], yes="allow", no="refuse"),
        "openat",
        _Op(_LD_ABS, _arg(2)),
        _Op(_JSET, _WRITE_FLAGS, yes="refuse", no="allow"),
        "enosys",
        _Op(_RET, _RET_ERRNO | _ENOSYS),
        "refuse",
        _Op(_RET, _RET_ERRNO | _EPERM),
        "kill",
        _Op(_RET, _RET_KILL_PROCESS),
        "allow",
        _Op(_RET, _RET_ALLOW),
    ]
    return _assemble(program)


def _libc() -> ctypes.CDLL:
    libc = ctypes.CDLL(None, use_errno=True)
    libc.prctl.restype = ctypes.c_int
    libc.prctl.argtypes = [
        ctypes.c_int,
        ctypes.c_ulong,
        ctypes.c_void_p,
        ctypes.c_ulong,
        ctypes.c_ulong,
    ]
    return libc


def _prctl(option: int, value: int = 0, pointer: object = None) -> bool:
    """prctl with all five arguments given: some options refuse a call whose unused ones are
    not zero."""
    if not LINUX:
        return False
    return int(_libc().prctl(option, value, pointer, 0, 0)) == 0


def machine() -> str:
    return platform.machine().lower()


def die_with_parent(parent_pid: int, signal_number: int = 9) -> bool:
    """The child dies by `signal_number` when the runner dies. False when not on Linux."""
    if not _prctl(_PR_SET_PDEATHSIG, signal_number):
        return False
    if os.getppid() != parent_pid:  # the runner died before the line above took hold
        os._exit(signal_number + 128)
    return True


def drop_bounding_set() -> None:
    """Empties the bounding set, while the right to do so (CAP_SETPCAP) is still held. Each
    drop is refused without it: then there is nothing this process could pass on."""
    if not LINUX:
        return
    try:
        with open("/proc/sys/kernel/cap_last_cap", encoding="ascii") as file:
            last = int(file.read())
    except (OSError, ValueError):
        last = 63
    for cap in range(last + 1):
        _prctl(_PR_CAPBSET_DROP, cap)


def become_user(uid: int, gid: int) -> bool:
    """Turns this process, which runs as root, into `uid` and `gid` for good: no extra groups,
    and the real, effective and saved ids all changed, so it can never come back. The kernel
    then also drops every capability and makes the process undumpable. True when the ids are
    exactly these afterwards. Needs CAP_SETUID and CAP_SETGID."""
    if not LINUX:
        return False
    try:
        os.setgroups([])
        os.setresgid(gid, gid, gid)
        os.setresuid(uid, uid, uid)
    except (OSError, OverflowError, ValueError):
        return False
    return (
        os.getresuid() == (uid, uid, uid)
        and os.getresgid() == (gid, gid, gid)
        and os.getgroups() in ([], [gid])
    )


def drop_capabilities() -> bool:
    """Gives up every capability: the bounding set (while the right to do so is still held),
    the ambient set, then the permitted, effective and inheritable sets. True when none is
    held. A plain user holds none to start with, and cannot empty its bounding set."""
    if not LINUX or machine() not in _CAPSET:
        return False
    drop_bounding_set()
    libc = _libc()
    libc.prctl(_PR_CAP_AMBIENT, _PR_CAP_AMBIENT_CLEAR_ALL, None, 0, 0)
    header = (ctypes.c_uint32 * 2)(_CAP_VERSION_3, 0)
    data = (ctypes.c_uint32 * 6)()  # two of (effective, permitted, inheritable), all empty
    libc.syscall.restype = ctypes.c_long
    if libc.syscall(ctypes.c_long(_CAPSET[machine()]), header, data) != 0:
        return False
    return capabilities_left() == 0


RUNNER_CAPABILITIES = {"CAP_CHOWN": 0, "CAP_KILL": 5, "CAP_SETGID": 6, "CAP_SETUID": 7}
"""What a root runner keeps. CAP_CHOWN: to give each reading folder to its read's group.
CAP_KILL: to kill a child that runs as another user. CAP_SETUID and CAP_SETGID: passed to the
child, which needs them to turn into its own user, and gives them up as it does."""


def _capability_sets() -> dict[str, int]:
    with open("/proc/self/status", encoding="ascii") as file:
        return {
            name: int(value.strip(), 16)
            for name, _, value in (row.partition(":") for row in file)
            if name in ("CapInh", "CapPrm", "CapEff", "CapAmb", "CapBnd")
        }


def keep_only_capabilities(keep: tuple[int, ...]) -> bool:
    """Gives up every capability but `keep`: from the bounding set first (while CAP_SETPCAP
    is still held), then the ambient set, then the permitted and effective sets are set to
    `keep` and the inheritable set emptied. True when no other capability is held or could
    be passed on, in any set, the bounding set included. False when not on Linux."""
    if not LINUX or machine() not in _CAPSET:
        return False
    wanted = 0
    for cap in keep:
        wanted |= 1 << cap
    try:
        with open("/proc/sys/kernel/cap_last_cap", encoding="ascii") as file:
            last = int(file.read())
    except (OSError, ValueError):
        last = 63
    for cap in range(last + 1):
        if cap not in keep:
            _prctl(_PR_CAPBSET_DROP, cap)
    libc = _libc()
    libc.prctl(_PR_CAP_AMBIENT, _PR_CAP_AMBIENT_CLEAR_ALL, None, 0, 0)
    header = (ctypes.c_uint32 * 2)(_CAP_VERSION_3, 0)
    low, high = wanted & 0xFFFFFFFF, wanted >> 32
    data = (ctypes.c_uint32 * 6)(low, low, 0, high, high, 0)  # effective, permitted, inheritable
    libc.syscall.restype = ctypes.c_long
    libc.syscall(ctypes.c_long(_CAPSET[machine()]), header, data)
    try:
        held = _capability_sets()
    except (OSError, ValueError):
        return False
    return all(value & ~wanted == 0 for value in held.values())


def capabilities_left() -> int:
    """The capabilities this process holds or could pass on, as one bit mask. The bounding
    set is not counted: a plain user cannot empty it, and it only limits what a new program
    could gain, which no new privileges and no execve already rule out."""
    left = 0
    with open("/proc/self/status", encoding="ascii") as file:
        for row in file:
            name, _, value = row.partition(":")
            if name in ("CapInh", "CapPrm", "CapEff", "CapAmb"):
                left |= int(value.strip(), 16)
    return left


def allow_only_reading() -> bool:
    """Installs the seccomp allow-list for this process and anything it would start. False
    when this system or machine cannot; then nothing was changed, except that the process
    may have given up the right to gain rights (no new privileges)."""
    if not LINUX or machine() not in _AUDIT_ARCH:
        return False
    program = _filter(machine(), os.getpid())
    buffer = ctypes.create_string_buffer(program, len(program))

    class SockFprog(ctypes.Structure):
        _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]

    prog = SockFprog(len(program) // 8, ctypes.cast(buffer, ctypes.c_void_p))
    if not _prctl(_PR_SET_NO_NEW_PRIVS, 1):
        return False
    return _prctl(_PR_SET_SECCOMP, _SECCOMP_MODE_FILTER, ctypes.addressof(prog))


def hide_from_same_user() -> bool:
    return _prctl(_PR_SET_DUMPABLE, 0)


def forget_environment(names: tuple[str, ...]) -> int:
    """Takes `names` out of this process's environment, and also wipes their bytes from the
    block the kernel shows as /proc/<pid>/environ: unsetenv alone leaves that block as it was
    at start. Returns how many entries were wiped there. The block is only written when it
    reads back exactly as /proc/self/environ says it is; otherwise only os.environ changes."""
    for name in names:
        os.environ.pop(name, None)
    if not LINUX:
        return 0
    try:
        with open("/proc/self/stat", "rb") as file:
            stat = file.read()
        # Fields after "(name)": the 3rd field is first. env_start is field 50, env_end 51.
        fields = stat[stat.rfind(b")") + 2 :].split()
        start, end = int(fields[47]), int(fields[48])
        with open("/proc/self/environ", "rb") as file:
            shown = file.read()
    except (OSError, ValueError, IndexError):
        return 0
    if start <= 0 or end - start != len(shown) or ctypes.string_at(start, len(shown)) != shown:
        return 0
    wiped = 0
    offset = 0
    for entry in shown.split(b"\0"):
        name = entry.split(b"=", 1)[0].decode("utf-8", "replace")
        if name in names and b"=" in entry:
            ctypes.memset(start + offset, 0, len(entry))
            wiped += 1
        offset += len(entry) + 1
    return wiped


def _parent_of(pid: int) -> int:
    with open(f"/proc/{pid}/stat", "rb") as file:
        stat = file.read()
    return int(stat[stat.rfind(b")") + 2 :].split()[1])


def ancestors_holding(names: tuple[str, ...]) -> list[int]:
    """The processes above this one, up to the first, whose environment this process can read
    and that holds one of `names`. A reading child of the same user could read them too: a
    shell, `uv run` or `pnpm` that started the runner keeps its own copy of the settings."""
    found = []
    wanted = tuple(name.encode() + b"=" for name in names)
    try:
        pid = os.getppid()
        seen: set[int] = set()
        while pid > 0 and pid not in seen:
            seen.add(pid)
            try:
                with open(f"/proc/{pid}/environ", "rb") as file:
                    entries = file.read().split(b"\0")
                if any(entry.startswith(wanted) for entry in entries):
                    found.append(pid)
            except OSError:
                pass
            pid = _parent_of(pid) if pid != 1 else 0
    except (OSError, ValueError, IndexError):
        pass
    return found


def become_subreaper() -> bool:
    return _prctl(_PR_SET_CHILD_SUBREAPER, 1)


def orphans(parent: int) -> list[int]:
    """The processes whose parent is `parent`, ended ones (zombies) too, so they can be
    reaped. Empty when /proc cannot be read."""
    found = []
    try:
        names = os.listdir("/proc")
    except OSError:
        return []
    for name in names:
        if not name.isdigit():
            continue
        try:
            with open(f"/proc/{name}/stat", "rb") as file:
                stat = file.read()
        except OSError:
            continue
        # "pid (name) state ppid ...": the name may hold spaces and brackets.
        fields = stat[stat.rfind(b")") + 2 :].split()
        if len(fields) > 1 and int(fields[1]) == parent:
            found.append(int(name))
    return found
