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
import threading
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


_BINARY = (
    b"PK\x03\x04",  # zip, docx, xlsx, pptx, jar
    b"PK\x05\x06",
    b"\x89PNG",
    b"\xff\xd8\xff",
    b"GIF8",
    b"\x1f\x8b",
    b"7z\xbc\xaf",
    b"Rar!",
    b"\xd0\xcf\x11\xe0",  # old Office files
    b"RIFF",
    b"\x00\x00\x01\x00",
    b"\x7fELF",
    b"MZ",
)
_BOMS = (b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")
_SNIFF = 1024


def _sniff(head: bytes, stated: str) -> str | None:
    """What the first bytes are, whatever the server said: "pdf", "text" (HTML or plain text) or
    None (anything else: an Office file, a zip, a picture, a program)."""
    if stated == _PDF:
        return "pdf" if b"%PDF-" in head[:_SNIFF] else None
    if head.lstrip()[:5] == b"%PDF-":
        return "pdf"
    if head.startswith(_BOMS):
        return "text"
    if head.startswith(_BINARY) or b"\x00" in head:
        return None
    return "text"


class _Stop:
    """Cuts one request short from another thread. The socket is shut down, so a read that is
    waiting returns at once. `why` is "timeout" (the total time ran out) or "cancelled".

    A buffered read waits for all the bytes it asked for, and the socket timeout counts one wait,
    not the whole: a server that sends one byte every few seconds never trips it. This does."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._sock: socket.socket | None = None
        self._timer: threading.Timer | None = None
        self.why: str | None = None

    def attach(self, sock: socket.socket) -> None:
        """Holds a copy of the socket's handle (dup): TLS wraps the original and lets it go, but a
        shutdown on the copy still ends the one connection."""
        with self._lock:
            self._sock = sock.dup()
            if self.why:
                self._cut()

    def timed_out(self) -> bool:
        return self.why == "timeout"

    def arm(self, seconds: float) -> None:
        with self._lock:
            if self._timer is None:
                self._timer = threading.Timer(max(seconds, 0.0), self.stop, args=("timeout",))
                self._timer.daemon = True
                self._timer.start()

    def stop(self, why: str) -> None:
        with self._lock:
            if self.why is None:
                self.why = why
                self._cut()

    def _cut(self) -> None:
        if self._sock is not None:
            with contextlib.suppress(OSError):
                self._sock.shutdown(socket.SHUT_RDWR)

    def close(self) -> None:
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
            if self._sock is not None:
                with contextlib.suppress(OSError):
                    self._sock.close()
                self._sock = None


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
            target = await self._target(current)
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

    async def _target(self, url: str) -> Target:
        # `_allow` is the tests' door for a local server; it also lets its port through.
        ports = None if self._allow is not None else guard.PORTS
        return await guard.check_target_async(
            url, self.config.never_hosts, self._lookup, self._allow, ports
        )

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
                where = await self._target(current)
                hop = await self._request(where, page=False)
                if hop.status in _REDIRECTS and hop.location:
                    current = urljoin(where.url, hop.location)
                    continue
                break
            else:
                return _Robots(now, None)
        except Refused as refused:
            if refused.reason in (
                "never_listed",
                "credentials_in_address",
                "timeout",
                "network_error",
            ):
                # The host is down, slow or its certificate is bad: say so, do not call it a
                # robots.txt we could not read. Nothing is kept: the next try asks again.
                raise
            # A refused redirect or a kind we do not read: the file is unreachable.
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
        # The turn is held until the thread really ends, also when this is cancelled: the pace
        # of the host must not run on while a request of ours is still open.
        async with self._turn(target.host):
            self.requests.append(target.url)
            deadline = self._clock() + self.config.total_timeout
            stop = _Stop()
            job = asyncio.ensure_future(asyncio.to_thread(self._get, target, page, deadline, stop))
            try:
                return await asyncio.shield(job)
            except asyncio.CancelledError:
                stop.stop("cancelled")
                while not job.done():
                    try:
                        await asyncio.wait({job})
                    except asyncio.CancelledError:
                        continue
                if not job.cancelled() and job.exception() is None:
                    left = job.result().path
                    if left is not None:
                        left.unlink(missing_ok=True)
                raise

    def _connection(
        self, target: Target, stop: _Stop, deadline: float
    ) -> http.client.HTTPConnection:
        cfg = self.config
        conn: http.client.HTTPConnection
        if target.scheme == "https":
            conn = http.client.HTTPSConnection(
                target.host, target.port, timeout=cfg.connect_timeout, context=self._tls
            )
        else:
            conn = http.client.HTTPConnection(target.host, target.port, timeout=cfg.connect_timeout)
        ip, port = target.ip, target.port
        clock = self._clock

        def create(
            address: tuple[str, int], timeout: float | None, source: object
        ) -> socket.socket:
            # The name was looked up and checked already. Connect to that address, not the name:
            # a second lookup could answer differently (DNS rebinding).
            sock = socket.create_connection((ip, port), timeout)
            # From here the socket is cut at the total deadline, whatever the server does.
            stop.attach(sock)
            stop.arm(deadline - clock())
            return sock

        conn._create_connection = create  # type: ignore[attr-defined]
        return conn

    def _get(self, target: Target, page: bool, deadline: float, stop: _Stop) -> _Hop:
        cfg = self.config
        conn = self._connection(target, stop, deadline)
        try:
            try:
                conn.connect()
                if conn.sock is not None:
                    conn.sock.settimeout(cfg.read_timeout)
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
                response = conn.getresponse()
            except http.client.InvalidURL:
                raise Refused("refused_address", "failed", "the address cannot be sent") from None
            except (OSError, http.client.HTTPException) as error:
                # Before ValueError: a certificate error is both an OSError and a ValueError.
                raise self._broke(target, stop, error) from None
            except (UnicodeError, ValueError):
                raise Refused("refused_address", "failed", "the address cannot be sent") from None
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
            if status >= 400 and not page:
                return _Hop(status, mime=mime)
            coding = (response.getheader("Content-Encoding") or "").strip().lower()
            if coding not in ("", "identity"):
                # We asked for no compression. A body in a coding we do not undo is not read.
                raise Refused(
                    "encoded", "skipped", f"the page comes encoded ({coding[:30]})", status
                )
            if page:
                if mime and mime not in _TEXT_TYPES and mime != _PDF and mime not in _NO_TYPE:
                    raise Refused(
                        "not_text_or_pdf",
                        "skipped",
                        f"the page is {mime}, not text or a PDF",
                        status,
                    )
                limit = cfg.pdf_max_bytes if mime == _PDF else cfg.html_max_bytes
            length_text = response.getheader("Content-Length")
            length = int(length_text) if length_text and length_text.isdigit() else None
            if length is not None and length > limit:
                raise Refused(
                    "too_large", "failed", f"the page is {length} bytes, over {limit}", status
                )
            return self._body(response, conn, stop, page, mime, limit, deadline, status, length)
        finally:
            stop.close()
            conn.close()

    @staticmethod
    def _broke(target: Target, stop: _Stop, error: BaseException) -> Refused:
        """What a failed connection, header or read was: the total time, or the network."""
        if stop.timed_out() or isinstance(error, TimeoutError):
            return Refused("timeout", "failed", f"{target.host} did not answer in time")
        detail = type(error).__name__
        if isinstance(error, ssl.SSLError):
            why = getattr(error, "verify_message", None) or getattr(error, "reason", None)
            detail = f"tls: {why or detail}"[:120]
        return Refused(
            "network_error",
            "failed",
            f"{target.host} could not be reached ({type(error).__name__})",
            detail=detail,
        )

    def _body(
        self,
        response: http.client.HTTPResponse,
        conn: http.client.HTTPConnection,
        stop: _Stop,
        page: bool,
        mime: str,
        limit: int,
        deadline: float,
        status: int,
        length: int | None,
    ) -> _Hop:
        handle, name = tempfile.mkstemp(prefix="hq-fetch-", dir=self._tmp)
        path = Path(name)
        digest = hashlib.sha256()
        size = 0
        head = bytearray()
        kind: str | None = None
        try:
            with os.fdopen(handle, "wb") as out:
                while True:
                    remaining = deadline - self._clock()
                    if remaining <= 0 or stop.why:
                        raise Refused("timeout", "failed", "the page took too long", status)
                    if conn.sock is not None:
                        conn.sock.settimeout(min(self.config.read_timeout, remaining))
                    try:
                        # read1: what has arrived, not a wait for all 64 KiB.
                        chunk = response.read1(65536)
                    except TimeoutError:
                        raise Refused(
                            "timeout", "failed", "the page stopped coming", status
                        ) from None
                    except (OSError, http.client.HTTPException):
                        if stop.timed_out():
                            raise Refused(
                                "timeout", "failed", "the page took too long", status
                            ) from None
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
                    if page and kind is None:
                        head += chunk[: _SNIFF - len(head)]
                        if len(head) >= _SNIFF:
                            kind = self._decide(bytes(head), mime, status)
                    digest.update(chunk)
                    out.write(chunk)
            if stop.timed_out():  # cut at the deadline: the end we saw is not the page's
                raise Refused("timeout", "failed", "the page took too long", status)
            if length is not None and size < length:
                raise Refused("network_error", "failed", "the connection broke", status)
            if page and kind is None:
                kind = self._decide(bytes(head), mime, status)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        if kind == "pdf":
            mime = _PDF
        return _Hop(status, mime=mime, path=path, size=size, sha256=digest.hexdigest())

    @staticmethod
    def _decide(head: bytes, mime: str, status: int) -> str:
        """The first bytes say what the page is, whatever the label. Only HTML, text and PDF."""
        kind = _sniff(head, mime)
        if kind is None:
            raise Refused("not_text_or_pdf", "skipped", "the page is not text or a PDF", status)
        return kind


__all__ = ["Fetched", "Fetcher"]
