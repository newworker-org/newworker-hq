"""config/fetch.yaml: who we are, the hosts we never read, the pace and the size caps."""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

DEFAULT_USER_AGENT = "newworker-fetcher/1.0 (+https://newworker.site)"
DEFAULT_NEVER = ("instagram.com", "linkedin.com")


class FetchConfigError(Exception):
    """The file is not usable. The runner does not start. The message says what to fix."""


@dataclass(frozen=True, slots=True)
class FetchConfig:
    """The built-in values are also the ones in config/fetch.yaml, so a container that does not
    carry the file still refuses the same hosts."""

    user_agent: str = DEFAULT_USER_AGENT
    robots_token: str = "newworker"
    never_hosts: tuple[str, ...] = DEFAULT_NEVER
    connect_timeout: float = 5.0
    read_timeout: float = 15.0
    total_timeout: float = 45.0
    host_pause: float = 2.0
    """At most one request to one host every this many seconds. Held per process: v1 runs one
    record container, so one process is the whole pace. More containers would each pace alone."""
    robots_keep: float = 900.0
    max_redirects: int = 5
    max_hosts_at_once: int = 4
    html_max_bytes: int = 5 * 1024 * 1024
    pdf_max_bytes: int = 30 * 1024 * 1024
    robots_max_bytes: int = 512 * 1024
    min_text_chars: int = 120

    @property
    def overall_timeout(self) -> float:
        """The last limit on one whole fetch (every redirect, every pause, robots.txt too)."""
        hops = self.max_redirects + 1
        return hops * 2 * (self.total_timeout + self.host_pause) + 10.0


_NUMBERS: dict[str, tuple[float, float]] = {
    "connect_timeout": (0.1, 120),
    "read_timeout": (0.1, 300),
    "total_timeout": (0.5, 900),
    "host_pause": (0, 3600),
    "robots_keep": (0, 86400),
    "max_redirects": (0, 20),
    "max_hosts_at_once": (1, 64),
    "html_max_bytes": (1024, 512 * 1024 * 1024),
    "pdf_max_bytes": (1024, 512 * 1024 * 1024),
    "robots_max_bytes": (1024, 8 * 1024 * 1024),
    "min_text_chars": (0, 100_000),
}
_INTS = {
    "max_redirects",
    "max_hosts_at_once",
    "html_max_bytes",
    "pdf_max_bytes",
    "robots_max_bytes",
    "min_text_chars",
}


def parse(raw: Mapping[str, Any]) -> FetchConfig:
    values: dict[str, Any] = {}
    for name, (low, high) in _NUMBERS.items():
        if name not in raw:
            continue
        given = raw[name]
        if isinstance(given, bool) or not isinstance(given, int | float):
            raise FetchConfigError(f"fetch.yaml: {name} must be a number.")
        if not low <= given <= high:
            raise FetchConfigError(f"fetch.yaml: {name} must be between {low:g} and {high:g}.")
        values[name] = int(given) if name in _INTS else float(given)
    for name in ("user_agent", "robots_token"):
        if name in raw:
            given = raw[name]
            if not isinstance(given, str) or not given.strip() or "\n" in given or "\r" in given:
                raise FetchConfigError(f"fetch.yaml: {name} must be one line of text.")
            values[name] = given.strip()
    agent = values.get("user_agent", DEFAULT_USER_AGENT)
    if "newworker" not in agent.lower() or "https://newworker.site" not in agent:
        raise FetchConfigError(
            "fetch.yaml: user_agent must name newworker and the address https://newworker.site."
        )
    if "never_hosts" in raw:
        listed = raw["never_hosts"]
        if not isinstance(listed, list) or not all(
            isinstance(h, str) and h.strip() for h in listed
        ):
            raise FetchConfigError("fetch.yaml: never_hosts must be a list of host names.")
        hosts = tuple(sorted({h.strip().lower().rstrip(".") for h in listed}))
        # The file can add hosts. It cannot take the two we always refuse off the list.
        values["never_hosts"] = tuple(sorted({*hosts, *DEFAULT_NEVER}))
    return FetchConfig(**values)


def load(path: Path | None) -> FetchConfig:
    """The file at `path`, or the built-in values when there is no file."""
    if path is None or not path.is_file():
        return FetchConfig()
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as error:
        raise FetchConfigError(f"fetch.yaml could not be read ({type(error).__name__}).") from None
    if raw is None:
        return FetchConfig()
    if not isinstance(raw, dict):
        raise FetchConfigError("fetch.yaml must be a list of settings (key: value).")
    return parse(raw)


def config_path(env: Mapping[str, str], root: Path | None) -> Path | None:
    """HQ_FETCH_CONFIG, or config/fetch.yaml in the checkout."""
    given = env.get("HQ_FETCH_CONFIG", "").strip()
    if given:
        path = Path(given)
        return path if path.is_absolute() else (root or Path.cwd()) / path
    return (root / "config" / "fetch.yaml") if root else None


__all__ = ["FetchConfig", "FetchConfigError", "config_path", "load", "parse"]
