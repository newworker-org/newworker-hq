"""Linux calls that close the reading child off, and that let the runner clear up after it.

In the child (before the reader is loaded):
  - die_with_parent: the kernel kills the child when the runner dies, even by SIGKILL
    (PR_SET_PDEATHSIG). A child whose runner is already gone stops at once.
  - no_new_processes: a seccomp filter. From then on the child cannot start a process or a
    program (fork, vfork, clone without CLONE_THREAD, execve), open a socket, or look into
    another process (ptrace, process_vm_readv/writev). Threads still work. The call needs no
    rights: it works for a plain user and for root alike, because the child first gives up the
    right to gain any (PR_SET_NO_NEW_PRIVS). Only on x86_64 and aarch64; elsewhere it is not
    set and the child says so.

In the runner:
  - become_subreaper: anything the child started, and that outlived it, comes back to the
    runner instead of to init (PR_SET_CHILD_SUBREAPER). So the runner can find it.
  - orphans: the runner's own child processes, read from /proc.
  - hide_from_same_user: other processes of the runner's user (the reading child among them)
    can no longer read the runner's environment or memory under /proc (PR_SET_DUMPABLE 0).
    This holds against a plain user. A process running as root can still read them.

Elsewhere than Linux each of these does nothing and says so by its return value.
"""

import ctypes
import os
import platform
import struct
import sys

LINUX = sys.platform.startswith("linux")

_PR_SET_PDEATHSIG = 1
_PR_SET_DUMPABLE = 4
_PR_SET_SECCOMP = 22
_PR_SET_CHILD_SUBREAPER = 36
_PR_SET_NO_NEW_PRIVS = 38
_SECCOMP_MODE_FILTER = 2

_RET_ALLOW = 0x7FFF0000
_RET_KILL_PROCESS = 0x80000000
_EPERM = 1
_ENOSYS = 38
_CLONE_THREAD = 0x00010000

# BPF: load a word, jump if equal, jump if any bit set, return.
_LD_ABS = 0x20
_JEQ = 0x15
_JSET = 0x45
_JGE = 0x35
_RET = 0x06

# (audit arch, clone, clone3, the other calls refused with EPERM)
_ARCHES: dict[str, tuple[int, int, int, tuple[int, ...]]] = {
    # x86_64: fork 57, vfork 58, execve 59, execveat 322, socket 41, socketpair 53,
    # ptrace 101, process_vm_readv 310, process_vm_writev 311
    "x86_64": (0xC000003E, 56, 435, (57, 58, 59, 322, 41, 53, 101, 310, 311)),
    # aarch64 has no fork or vfork: execve 221, execveat 281, socket 198, socketpair 199,
    # ptrace 117, process_vm_readv 270, process_vm_writev 271
    "aarch64": (0xC00000B7, 220, 435, (221, 281, 198, 199, 117, 270, 271)),
}


def _prctl(option: int, value: int = 0, pointer: object = None) -> bool:
    """prctl with all five arguments given: some options refuse a call whose unused ones are
    not zero."""
    if not LINUX:
        return False
    libc = ctypes.CDLL(None, use_errno=True)
    libc.prctl.restype = ctypes.c_int
    libc.prctl.argtypes = [
        ctypes.c_int,
        ctypes.c_ulong,
        ctypes.c_void_p,
        ctypes.c_ulong,
        ctypes.c_ulong,
    ]
    return int(libc.prctl(option, value, pointer, 0, 0)) == 0


def die_with_parent(parent_pid: int, signal_number: int = 9) -> bool:
    """The child dies by `signal_number` when the runner dies. False when not on Linux."""
    if not _prctl(_PR_SET_PDEATHSIG, signal_number):
        return False
    if os.getppid() != parent_pid:  # the runner died before the line above took hold
        os._exit(signal_number + 128)
    return True


def hide_from_same_user() -> bool:
    return _prctl(_PR_SET_DUMPABLE, 0)


def become_subreaper() -> bool:
    return _prctl(_PR_SET_CHILD_SUBREAPER, 1)


def _filter(machine: str) -> bytes:
    arch, clone, clone3, refused = _ARCHES[machine]
    code: list[tuple[int, int, int, int]] = [
        (_LD_ABS, 0, 0, 4),  # the arch the call was made with
        (_JEQ, 1, 0, arch),
        (_RET, 0, 0, _RET_KILL_PROCESS),  # another ABI (32-bit calls on x86_64): never ours
        (_LD_ABS, 0, 0, 0),  # the call's number
    ]
    if machine == "x86_64":  # the x32 numbers
        code += [(_JGE, 0, 1, 0x40000000), (_RET, 0, 0, 0x00050000 | _EPERM)]
    for number in refused:
        code += [(_JEQ, 0, 1, number), (_RET, 0, 0, 0x00050000 | _EPERM)]
    # clone3 hides its flags in memory a filter cannot read: say it is not there, so the
    # C library falls back to clone, whose flags it can.
    code += [(_JEQ, 0, 1, clone3), (_RET, 0, 0, 0x00050000 | _ENOSYS)]
    code += [
        (_JEQ, 0, 4, clone),
        (_LD_ABS, 0, 0, 16),  # the low word of clone's flags
        (_JSET, 0, 1, _CLONE_THREAD),
        (_RET, 0, 0, _RET_ALLOW),  # a thread
        (_RET, 0, 0, 0x00050000 | _EPERM),  # a process
        (_RET, 0, 0, _RET_ALLOW),
    ]
    return b"".join(struct.pack("=HBBI", c, jt, jf, k) for c, jt, jf, k in code)


def no_new_processes() -> bool:
    """Installs the seccomp filter for this process and all it would start. False when this
    system or machine cannot; then nothing was changed."""
    machine = platform.machine().lower()
    if not LINUX or machine not in _ARCHES:
        return False
    program = _filter(machine)
    buffer = ctypes.create_string_buffer(program, len(program))

    class SockFprog(ctypes.Structure):
        _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]

    prog = SockFprog(len(program) // 8, ctypes.cast(buffer, ctypes.c_void_p))
    if not _prctl(_PR_SET_NO_NEW_PRIVS, 1):
        return False
    return _prctl(_PR_SET_SECCOMP, _SECCOMP_MODE_FILTER, ctypes.addressof(prog))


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
