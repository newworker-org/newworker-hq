"""The runner's settings, read from the environment once, at start.

Every name is listed in .env.example with a fake or default value. A value that is set but
cannot be read stops the runner with a plain message: a wrong limit must never pass quietly.
"""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

BEAT_SECONDS = 5.0
"""docs/contracts/events.md: a working worker rewrites its beat every 5 seconds."""


class SettingsError(Exception):
    """The runner must not start with these settings. The message says why."""


@dataclass(frozen=True, slots=True)
class ReadLimits:
    """How the child process that reads one file is closed off."""

    timeout_seconds: float = 150.0
    """The kill timer. The reader's own clock stops at 120 seconds and says why; this is the
    backstop for code that never asks that clock."""
    memory_bytes: int = 1536 * 1024 * 1024
    """The child's address space (RLIMIT_AS on Linux). 1.5 GB."""


@dataclass(frozen=True, slots=True)
class RunnerSettings:
    database_url: str
    """The hq_record login (RECORD_DATABASE_URL). Never the owner."""
    storage_dir: Path
    read: ReadLimits = ReadLimits()
    lease_seconds: float = 60.0
    """How long a task stays ours without a beat. Each beat renews it. When it runs out, the
    next runner takes the task again."""
    max_attempts: int = 3
    poll_seconds: float = 2.0
    """How long the runner waits before it looks again when no task is due."""
    beat_seconds: float = BEAT_SECONDS
    retry_seconds: float = 30.0
    """A task given back after an error waits this long, times its attempts, before it is due."""
    workers_dir: Path | None = None
    """The worker cards (workers/*.yaml). They say which workers start after a file is read.
    None: no follow-up tasks are started."""


def repository_root() -> Path | None:
    """The checkout this package sits in, or None when it is installed elsewhere (a container)."""
    for folder in Path(__file__).resolve().parents:
        if (folder / "pnpm-workspace.yaml").is_file() and (folder / "services").is_dir():
            return folder
    return None


def load_env_file(env: dict[str, str], path: Path | None = None) -> None:
    """Fills in names from the checkout's .env that are not set yet. A value already set wins.

    Only plain NAME=value lines are read. Quotes around a value are taken off. Without quotes,
    " #" starts a comment.
    """
    root = repository_root()
    path = path or (root / ".env" if root else None)
    if path is None or not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name, value = name.removeprefix("export ").strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        else:
            value = value.split(" #", 1)[0].strip()
        if name and name not in env:
            env[name] = value


def _number(env: Mapping[str, str], name: str, default: float, low: float, high: float) -> float:
    raw = env.get(name, "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        raise SettingsError(f"{name} is {raw!r}. It must be a number.") from None
    if not low <= value <= high:
        raise SettingsError(f"{name} is {raw}. It must be between {low:g} and {high:g}.")
    return value


def storage_dir(env: Mapping[str, str]) -> Path:
    """STORAGE_DIR. A relative path is taken from the repository's root, so the runner and
    "pnpm file:keep" find the same folder from wherever they were started."""
    raw = env.get("STORAGE_DIR", "").strip() or "./.storage"
    path = Path(raw)
    if not path.is_absolute():
        root = repository_root()
        path = (root or Path.cwd()) / path
    return path.resolve()


def workers_dir(env: Mapping[str, str]) -> Path | None:
    """HQ_WORKERS_DIR, or the checkout's workers/ folder. A relative path is taken from the
    repository's root. None when it is not set and the package is installed elsewhere."""
    raw = env.get("HQ_WORKERS_DIR", "").strip()
    root = repository_root()
    if not raw:
        return (root / "workers").resolve() if root else None
    path = Path(raw)
    if not path.is_absolute():
        path = (root or Path.cwd()) / path
    return path.resolve()


def read_settings(env: Mapping[str, str] | None = None) -> RunnerSettings:
    env = os.environ if env is None else env
    url = env.get("RECORD_DATABASE_URL", "").strip()
    if not url:
        raise SettingsError(
            "RECORD_DATABASE_URL is not set. It is the hq_record login: see .env.example."
        )
    timeout = _number(env, "HQ_READ_TIMEOUT_SECONDS", 150.0, 1, 3600)
    memory_mb = _number(env, "HQ_READ_MEMORY_MB", 1536, 256, 65536)
    # At least three beats, so one slow beat does not lose the task.
    lease = _number(env, "HQ_RECORD_LEASE_SECONDS", 60.0, BEAT_SECONDS * 3, 3600)
    return RunnerSettings(
        database_url=url,
        storage_dir=storage_dir(env),
        read=ReadLimits(timeout_seconds=timeout, memory_bytes=int(memory_mb * 1024 * 1024)),
        lease_seconds=lease,
        max_attempts=int(_number(env, "HQ_RECORD_MAX_ATTEMPTS", 3, 1, 20)),
        poll_seconds=_number(env, "HQ_RECORD_POLL_SECONDS", 2.0, 0.1, 300),
        workers_dir=workers_dir(env),
    )
