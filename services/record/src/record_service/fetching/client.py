"""The fetcher: one polite GET, with every guard in front of it.

Plain HTTP(S) GET. No cookies are kept or sent, no sign-in, no form, no script. Only http and
https. At most `max_redirects` redirects. Before each request (the first and every redirect):
the address rules (guard.py), then robots.txt, then the pause for that host. The connection goes
to the address the check passed, never to the name again.

The pace holds per process: v1 runs one record container, so one process is the whole pace. A
second container would pace on its own, and the host would see two of us.
"""

import asyncio
import contextlib
import hashlib
import http.client
import os
import socket
import ssl
import tempfile
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urljoin
from urllib.robotparser import RobotFileParser

from . import guard
from .config import FetchConfig
from .guard import IP, Refused, Resolver, Target

_REDIRECTS = frozenset({301, 302, 303, 307, 308})
_ACCEPT = "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8,*/*;q=0.1"
_TEXT_TYPES = frozenset(
    {
        "text/html",
        "application/xhtml+xml",
        "text/plain",
        "text/markdown",
        "text/x-markdown",
        "text/csv",
    }
)
_PDF = "application/pdf"
_NO_TYPE = frozenset({"", "application/octet-stream", "binary/octet-stream"})


@dataclass(slots=True)
class Fetched:
    """A page that came back whole. `path` is a temporary file the caller must remove."""

    path: Path
    status: int
    url: str
    """The address the bytes came from, after redirects."""
    mime: str
    """The content type the server stated, without parameters. "" when it stated none."""
    size: int
    sha256: str
    redirects: int


@dataclass(slots=True)
class _Hop:
    status: int
    location: str | None = None
    mime: str = ""
    path: Path | None = None
    size: int = 0
    sha256: str = ""


@dataclass(slots=True)
class _Robots:
    at: float
    parser: RobotFileParser | None
    """None: the file could not be had (a server error or no answer): nothing may be fetched."""
    allow_all: bool = False


def _sniff_ok(head: bytes) -> bool:
    """For a server that states no type: is it a PDF or plain text or HTML, by its bytes?"""
    if b"%PDF-" in head[:1024]:
        return True
    if b"\x00" in head or head.startswith(b"PK\x03\x04") or head.startswith(b"\x89PNG"):
        return False
    return not (head.startswith(b"\xff\xd8\xff") or head.startswith(b"GIF8"))


class Fetcher:
    def __init__(
        self,
        config: FetchConfig,
        *,
        lookup: Resolver = guard.resolve,
        allow: Callable[[IP], bool] | None = None,
        tls: ssl.SSLContext | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        tmp_dir: Path | None = None,
    ) -> None:
        """`lookup`, `allow`, `tls`, `clock` and `sleep` exist so tests can use a local server and
        a fast clock. The runner passes none of them."""
        self.config = config
        self._lookup = lookup
        self._allow = allow
        self._tls = tls or ssl.create_default_context()
        self._clock = clock
        self._sleep = sleep
        self._tmp = tmp_dir
        self._robots: dict[str, _Robots] = {}
        self._robots_lock: dict[str, asyncio.Lock] = {}
        self._last: dict[str, float] = {}
        self._host_lock: dict[str, asyncio.Lock] = {}
        self._hosts = asyncio.Semaphore(config.max_hosts_at_once)
        self.requests: list[str] = []
        """Every address asked for, in order (robots.txt included). For tests and the log."""

    # ---------- the way in ----------

    async def fetch(self, url: str) -> Fetched:
        """Gets `url`. Raises Refused: for a rule of ours (robots, the list, an address inside, a
        kind we do not read) and for what went wrong (a timeout, a size, an HTTP error)."""
        current = url
        for hops in range(self.config.max_redirects + 1):
            target = self._target(current)
            await self._check_robots(target)
            hop = await self._request(target, page=True)
            if hop.status in _REDIRECTS:
                if not hop.location:
                    raise Refused(
                        "http_error", "failed", "a redirect with no place to go", hop.status
                    )
                current = urljoin(target.url, hop.location)
                continue
            assert hop.path is not None
            return Fetched(
                path=hop.path,
                status=hop.status,
                url=target.url,
                mime=hop.mime,
                size=hop.size,
                sha256=hop.sha256,
                redirects=hops,
            )
        raise Refused(
            "too_many_redirects",
            "failed",
            f"more than {self.config.max_redirects} redirects",
        )

    def _target(self, url: str) -> Target:
        return guard.check_target(url, self.config.never_hosts, self._lookup, self._allow)

    # ---------- politeness ----------

    @contextlib.asynccontextmanager
    async def _turn(self, host: str):  # type: ignore[no-untyped-def]
        """One request to `host` at a time, at least `host_pause` after the last one began, and
        no more than `max_hosts_at_once` hosts at the same moment."""
        lock = self._host_lock.setdefault(host, asyncio.Lock())
        async with self._hosts, lock:
            last = self._last.get(host)
            if last is not None:
                wait = last + self.config.host_pause - self._clock()
                if wait > 0:
                    await self._sleep(wait)
            self._last[host] = self._clock()
            try:
                yield
            finally:
                self._last[host] = max(self._last[host], self._clock())

    async def _check_robots(self, target: Target) -> None:
        origin = f"{target.scheme}://{target.host}:{target.port}"
        lock = self._robots_lock.setdefault(origin, asyncio.Lock())
        async with lock:
            kept = self._robots.get(origin)
            if kept is None or self._clock() - kept.at > self.config.robots_keep:
                kept = await self._load_robots(target, origin)
                self._robots[origin] = kept
        if kept.allow_all:
            return
        if kept.parser is None:
            raise Refused(
                "robots", "skipped", f"{target.host}'s robots.txt could not be read: not fetched"
            )
        if not kept.parser.can_fetch(self.config.robots_token, target.url):
            raise Refused("robots", "skipped", f"{target.host}'s robots.txt does not allow this")

    async def _load_robots(self, target: Target, origin: str) -> _Robots:
        robots_url = f"{origin}/robots.txt"
        now = self._clock()
        try:
            current = robots_url
            for _ in range(self.config.max_redirects + 1):
                where = self._target(current)
                hop = await self._request(where, page=False)
                if hop.status in _REDIRECTS and hop.location:
                    current = urljoin(where.url, hop.location)
                    continue
                break
            else:
                return _Robots(now, None)
        except Refused as refused:
            if refused.reason in ("never_listed", "credentials_in_address"):
                raise
            # A refused redirect, a timeout, no answer: the file is unreachable.
            return _Robots(now, None)
        if hop.status in _REDIRECTS:
            return _Robots(now, None)
        if 400 <= hop.status < 500:  # no robots.txt: nothing is forbidden (RFC 9309)
            return _Robots(now, None, allow_all=True)
        if hop.status >= 500 or hop.path is None:
            return _Robots(now, None)
        try:
            text = hop.path.read_bytes().decode("utf-8", errors="replace")
        finally:
            hop.path.unlink(missing_ok=True)
        parser = RobotFileParser()
        parser.parse(text.splitlines())
        parser.modified()  # without it can_fetch() takes the file as not yet read
        return _Robots(now, parser)

    # ---------- one request ----------

    async def _request(self, target: Target, *, page: bool) -> _Hop:
        async with self._turn(target.host):
            self.requests.append(target.url)
            deadline = self._clock() + self.config.total_timeout
            return await asyncio.to_thread(self._get, target, page, deadline)

    def _connection(self, target: Target) -> http.client.HTTPConnection:
        cfg = self.config
        conn: http.client.HTTPConnection
        if target.scheme == "https":
            conn = http.client.HTTPSConnection(
                target.host, target.port, timeout=cfg.connect_timeout, context=self._tls
            )
        else:
            conn = http.client.HTTPConnection(target.host, target.port, timeout=cfg.connect_timeout)
        ip, port = target.ip, target.port

        def create(
            address: tuple[str, int], timeout: float | None, source: object
        ) -> socket.socket:
            # The name was looked up and checked already. Connect to that address, not the name:
            # a second lookup could answer differently (DNS rebinding).
            return socket.create_connection((ip, port), timeout)

        conn._create_connection = create  # type: ignore[attr-defined]
        return conn

    def _get(self, target: Target, page: bool, deadline: float) -> _Hop:
        cfg = self.config
        conn = self._connection(target)
        try:
            try:
                conn.request(
                    "GET",
                    target.path,
                    headers={
                        "User-Agent": cfg.user_agent,
                        "Accept": _ACCEPT if page else "text/plain,*/*;q=0.1",
                        "Accept-Encoding": "identity",
                        "Connection": "close",
                    },
                )
                if conn.sock is not None:
                    conn.sock.settimeout(cfg.read_timeout)
                response = conn.getresponse()
            except TimeoutError:
                raise Refused(
                    "timeout", "failed", f"{target.host} did not answer in time"
                ) from None
            except http.client.InvalidURL:
                raise Refused("refused_address", "failed", "the address cannot be sent") from None
            except (OSError, http.client.HTTPException, ssl.SSLError) as error:
                raise Refused(
                    "network_error",
                    "failed",
                    f"{target.host} could not be reached ({type(error).__name__})",
                ) from None
            status = response.status
            if status in _REDIRECTS:
                return _Hop(status, response.getheader("Location"))
            mime = (response.getheader("Content-Type") or "").split(";")[0].strip().lower()
            if not page:
                limit = cfg.robots_max_bytes
            else:
                if status != 200:
                    raise Refused(
                        "http_error", "failed", f"{target.host} answered {status}", status
                    )
                if mime and mime not in _TEXT_TYPES and mime != _PDF and mime not in _NO_TYPE:
                    raise Refused(
                        "not_text_or_pdf",
                        "skipped",
                        f"the page is {mime}, not text or a PDF",
                        status,
                    )
                limit = cfg.pdf_max_bytes if mime == _PDF else cfg.html_max_bytes
            if status >= 400 and not page:
                return _Hop(status, mime=mime)
            length = response.getheader("Content-Length")
            if length and length.isdigit() and int(length) > limit:
                raise Refused(
                    "too_large", "failed", f"the page is {int(length)} bytes, over {limit}", status
                )
            return self._body(response, conn, page, mime, limit, deadline, status)
        finally:
            conn.close()

    def _body(
        self,
        response: http.client.HTTPResponse,
        conn: http.client.HTTPConnection,
        page: bool,
        mime: str,
        limit: int,
        deadline: float,
        status: int,
    ) -> _Hop:
        handle, name = tempfile.mkstemp(prefix="hq-fetch-", dir=self._tmp)
        path = Path(name)
        digest = hashlib.sha256()
        size = 0
        first = True
        try:
            with os.fdopen(handle, "wb") as out:
                while True:
                    remaining = deadline - self._clock()
                    if remaining <= 0:
                        raise Refused("timeout", "failed", "the page took too long", status)
                    if conn.sock is not None:
                        conn.sock.settimeout(min(self.config.read_timeout, remaining))
                    try:
                        chunk = response.read(65536)
                    except TimeoutError:
                        raise Refused(
                            "timeout", "failed", "the page stopped coming", status
                        ) from None
                    except (OSError, http.client.HTTPException):
                        raise Refused(
                            "network_error", "failed", "the connection broke", status
                        ) from None
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > limit:
                        raise Refused(
                            "too_large", "failed", f"the page is larger than {limit} bytes", status
                        )
                    if first and page and mime in _NO_TYPE and not _sniff_ok(chunk):
                        raise Refused(
                            "not_text_or_pdf", "skipped", "the page is not text or a PDF", status
                        )
                    first = False
                    digest.update(chunk)
                    out.write(chunk)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return _Hop(status, mime=mime, path=path, size=size, sha256=digest.hexdigest())


__all__ = ["Fetched", "Fetcher"]
