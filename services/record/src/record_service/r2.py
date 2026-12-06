"""Kept files in Cloudflare R2, through its S3-compatible API. The store in production.

The record service runs in a container, not in a Worker, so it has no R2 binding. It signs
each request itself (AWS Signature Version 4, which R2 takes) with an access key of its own
that may only read and write objects in the one bucket (docs/deploy.md). The standard
library is enough for two calls, GET and PUT, so no S3 package is added.

Keys follow storage.py, and a key that is not plain is refused before any call. A key is
letters, digits, ".", "_", "-" and "/" only, so it goes into the address as it is: there is
nothing to escape.

Whole or not at all: R2 keeps an object only once its whole body has arrived. A PUT carries
the body's MD5 in Content-MD5, which R2's S3 page lists as supported: a body that arrives
changed does not match it and is refused. The body's SHA-256 is in the signature too, but
R2's page does not say that R2 checks it against the body, so nothing here counts on it.

Two kinds of failure, so the runner treats them apart:
  - StorageError: the object is not there (404), or the key is not plain. The file's fault;
    the record fails and says why.
  - StorageUnavailable: R2 could not be reached, took too long, or answered anything else
    (5xx, 429, 403 after a key change, a redirect). Nobody's fault for good: the runner
    gives the task back and tries it again later, under its usual lease and retry rules.
Every call has an overall time limit, not only a limit per socket read, so a server that
trickles one byte a minute cannot hold a task for ever.

Only the runner talks to R2. The reading child never does: it gets a private copy of the
one file, no environment, no network, and on a host where the runner is root another user
(reading/child.py says what still holds on a laptop).
"""

import base64
import hashlib
import hmac
import http.client
import io
import os
import shutil
import ssl
import tempfile
import time
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO
from urllib.parse import urlsplit

from .storage import StorageError, StorageUnavailable, check_key

READ_FOLDER_PREFIX = "hq-read-raw-"
"""A downloaded copy lives in a folder named like the reading folders (reading/isolate.py),
so the runner's start removes one that a killed runner left behind."""

CALL_SECONDS = 120.0
"""The most one call to R2 may take, from start to the last byte. Well under the age at
which the runner's start removes a reading folder (twice the kill timer plus a minute).
It is the floor: a download of a known size gets more (`seconds_for`)."""
DOWNLOAD_BYTES_PER_SECOND = 8 * 1024 * 1024
"""What a download of a big file is expected to manage at the least: 8 MB a second. Each wait
for the network still has SOCKET_SECONDS, so a stalled server is cut long before."""
CLAIM_HEADER = "x-amz-meta-sha256"
"""The answer header that carries the SHA-256 the browser claimed for a file sent in parts
(F1 sets it as the object's custom metadata `sha256`)."""
SOCKET_SECONDS = 30.0
"""The most one wait for the network may take inside a call."""

_CHUNK = 1024 * 1024
_ALGORITHM = "AWS4-HMAC-SHA256"


@dataclass(frozen=True, slots=True)
class R2Settings:
    endpoint: str
    """https://<account id>.eu.r2.cloudflarestorage.com for a bucket in the EU jurisdiction."""
    bucket: str
    access_key_id: str
    secret_access_key: str = field(repr=False)
    """Never printed and never logged. The runner takes it out of its environment once it is
    read (runner.main)."""
    region: str = "auto"
    """R2's own region name. Its S3 page says "auto"."""


def seconds_for(size: int | None, floor: float = CALL_SECONDS) -> float:
    """The time limit of one download: the floor, plus the file's size at 8 MB a second."""
    return floor + (max(size, 0) / DOWNLOAD_BYTES_PER_SECOND if size else 0.0)


@dataclass(frozen=True, slots=True)
class Copy:
    """A downloaded copy: where it is, and the SHA-256 the object claims for itself (R2's
    custom metadata `sha256`), or None when it names none."""

    path: Path
    claim: str | None


def _hmac(key: bytes, text: str) -> bytes:
    return hmac.new(key, text.encode("utf-8"), hashlib.sha256).digest()


def sign(
    *,
    method: str,
    host: str,
    path: str,
    headers: Mapping[str, str],
    payload_sha256: str,
    when: datetime,
    region: str,
    access_key_id: str,
    secret_access_key: str,
    service: str = "s3",
) -> dict[str, str]:
    """The headers that sign one request with AWS Signature Version 4: `headers` itself plus
    host, x-amz-date, x-amz-content-sha256 and Authorization. `path` is already in its
    canonical form (our keys need no escaping), and there is no query. `when` is any aware
    time; the signature is made in UTC."""
    amz_date = when.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
    day = amz_date[:8]
    signed = {k.lower(): " ".join(v.split()) for k, v in headers.items()}
    signed |= {"host": host, "x-amz-date": amz_date, "x-amz-content-sha256": payload_sha256}
    names = sorted(signed)
    canonical = "\n".join(
        [
            method,
            path,
            "",
            "".join(f"{n}:{signed[n]}\n" for n in names),
            ";".join(names),
            payload_sha256,
        ]
    )
    scope = f"{day}/{region}/{service}/aws4_request"
    to_sign = "\n".join(
        [_ALGORITHM, amz_date, scope, hashlib.sha256(canonical.encode("utf-8")).hexdigest()]
    )
    key = _hmac(("AWS4" + secret_access_key).encode("utf-8"), day)
    for part in (region, service, "aws4_request"):
        key = _hmac(key, part)
    signature = hmac.new(key, to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    return {
        **dict(headers),
        "host": host,
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_sha256,
        "authorization": (
            f"{_ALGORITHM} Credential={access_key_id}/{scope}, "
            f"SignedHeaders={';'.join(names)}, Signature={signature}"
        ),
    }


def _hashes(source: Path) -> tuple[str, str, int]:
    """The SHA-256 (hex), the MD5 (base64) and the size of a file, in one pass."""
    sha, md5, size = hashlib.sha256(), hashlib.md5(usedforsecurity=False), 0
    with source.open("rb") as file:
        while chunk := file.read(_CHUNK):
            sha.update(chunk)
            md5.update(chunk)
            size += len(chunk)
    return sha.hexdigest(), base64.b64encode(md5.digest()).decode("ascii"), size


class _Deadline:
    """The end of one call. Each wait for the network is cut to what is left of it."""

    def __init__(self, seconds: float, socket_seconds: float) -> None:
        self.seconds = seconds
        self.socket_seconds = socket_seconds
        self.end = time.monotonic() + seconds

    def late(self) -> StorageUnavailable:
        return StorageUnavailable(f"R2 took longer than {self.seconds:g} s")

    def passed(self) -> bool:
        return time.monotonic() >= self.end

    def left(self) -> float:
        left = self.end - time.monotonic()
        if left <= 0:
            raise self.late()
        return min(left, self.socket_seconds)

    def tighten(self, connection: http.client.HTTPConnection) -> None:
        left = self.left()
        if connection.sock is not None:
            connection.sock.settimeout(left)


class _TimedBody:
    """A body that http.client sends in blocks, with the call's time checked before each."""

    def __init__(
        self, body: BinaryIO, deadline: _Deadline, connection: http.client.HTTPConnection
    ) -> None:
        self.body, self.deadline, self.connection = body, deadline, connection

    def read(self, size: int = -1) -> bytes:
        self.deadline.tighten(self.connection)
        return self.body.read(size)


class R2Storage:
    """The same three calls as LocalStorage (storage.Storage), on one R2 bucket."""

    def __init__(
        self,
        settings: R2Settings,
        *,
        tls: ssl.SSLContext | None = None,
        call_seconds: float = CALL_SECONDS,
        socket_seconds: float = SOCKET_SECONDS,
    ) -> None:
        parts = urlsplit(settings.endpoint)
        if parts.scheme not in {"https", "http"} or not parts.hostname:
            raise StorageError("the R2 address must be https://<host>")
        self.settings = settings
        self._https = parts.scheme == "https"
        self._host = parts.hostname
        self._port = parts.port
        self._host_header = parts.netloc
        self._tls = tls
        self.call_seconds = call_seconds
        self.socket_seconds = socket_seconds

    def _connection(self, deadline: _Deadline) -> http.client.HTTPConnection:
        timeout = deadline.left()
        if self._https:
            context = self._tls or ssl.create_default_context()
            return http.client.HTTPSConnection(
                self._host, self._port, timeout=timeout, context=context
            )
        return http.client.HTTPConnection(self._host, self._port, timeout=timeout)

    def _send(
        self,
        method: str,
        key: str,
        *,
        deadline: _Deadline,
        headers: Mapping[str, str],
        payload_sha256: str,
        body: BinaryIO | None = None,
    ) -> tuple[http.client.HTTPConnection, http.client.HTTPResponse]:
        path = f"/{self.settings.bucket}/{check_key(key)}"
        signed = sign(
            method=method,
            host=self._host_header,
            path=path,
            headers=headers,
            payload_sha256=payload_sha256,
            when=datetime.now(UTC),
            region=self.settings.region,
            access_key_id=self.settings.access_key_id,
            secret_access_key=self.settings.secret_access_key,
        )
        connection = self._connection(deadline)
        try:
            connection.connect()
            deadline.tighten(connection)
            timed = _TimedBody(body, deadline, connection) if body is not None else None
            connection.request(method, path, body=timed, headers=signed)
            deadline.tighten(connection)
            return connection, connection.getresponse()
        except StorageUnavailable:
            connection.close()
            raise
        except (OSError, http.client.HTTPException, ValueError) as error:
            # Only the kind of error: its text could quote a header, and a header holds the
            # key's id and a signature.
            connection.close()
            if deadline.passed():
                raise deadline.late() from None
            raise StorageUnavailable(
                f"R2 could not be reached, or the call broke off ({type(error).__name__})"
            ) from None

    @contextmanager
    def local_copy(self, key: str) -> Iterator[Path]:
        """Downloads the object to a private temporary file, for as long as the block runs.
        The folder is the runner's alone (0700), and it is removed after, whatever happens."""
        with self.copy_of(key) as copy:
            yield copy.path

    @contextmanager
    def copy_of(self, key: str, size: int | None = None) -> Iterator[Copy]:
        """Like local_copy, and also the object's claim (the header `x-amz-meta-sha256`), from
        the same call. `size` is the file's size when it is known: it lengthens the time
        limit (8 MB a second on top of CALL_SECONDS). The body streams to the file; it is
        never held in memory."""
        check_key(key)
        deadline = _Deadline(seconds_for(size, self.call_seconds), self.socket_seconds)
        folder = Path(tempfile.mkdtemp(prefix=READ_FOLDER_PREFIX))
        try:
            path = folder / "raw"
            claim: str | None = None
            connection, answer = self._send(
                "GET",
                key,
                deadline=deadline,
                headers={},
                payload_sha256=hashlib.sha256(b"").hexdigest(),
            )
            try:
                if answer.status == 404:
                    raise StorageError("the stored copy is missing")
                if answer.status != 200:
                    raise StorageUnavailable(f"R2 answered {answer.status} to a read")
                given = answer.getheader(CLAIM_HEADER)
                claim = given.strip().lower() if given and given.strip() else None
                handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(handle, "wb") as file:
                    while True:
                        deadline.tighten(connection)
                        # read1: what has arrived, up to a chunk. read() would wait for the
                        # whole chunk, however slowly it comes.
                        chunk = answer.read1(_CHUNK)
                        if not chunk:
                            break
                        file.write(chunk)
            except (OSError, http.client.HTTPException) as error:
                if deadline.passed():
                    raise deadline.late() from None
                raise StorageUnavailable(
                    f"the stored copy could not be fetched ({type(error).__name__})"
                ) from None
            finally:
                connection.close()
            yield Copy(path, claim)
        finally:
            shutil.rmtree(folder, ignore_errors=True)

    def _put(self, key: str, body: BinaryIO, sha256: str, md5: str, size: int) -> None:
        deadline = _Deadline(self.call_seconds, self.socket_seconds)
        connection, answer = self._send(
            "PUT",
            key,
            deadline=deadline,
            headers={"content-length": str(size), "content-md5": md5},
            payload_sha256=sha256,
            body=body,
        )
        try:
            deadline.tighten(connection)
            answer.read()
            if answer.status != 200:
                raise StorageUnavailable(f"R2 answered {answer.status} to a write")
        except (OSError, http.client.HTTPException) as error:
            if deadline.passed():
                raise deadline.late() from None
            raise StorageUnavailable(
                f"R2 did not confirm the write ({type(error).__name__})"
            ) from None
        finally:
            connection.close()

    def put_text(self, key: str, text: str) -> None:
        check_key(key)
        data = text.encode("utf-8")
        md5 = base64.b64encode(hashlib.md5(data, usedforsecurity=False).digest()).decode("ascii")
        self._put(key, io.BytesIO(data), hashlib.sha256(data).hexdigest(), md5, len(data))

    def put_file(self, key: str, source: Path) -> None:
        check_key(key)
        sha256, md5, size = _hashes(source)
        with source.open("rb") as file:
            self._put(key, file, sha256, md5, size)
