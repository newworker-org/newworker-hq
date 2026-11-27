"""Kept files in Cloudflare R2, through its S3-compatible API. The store in production.

The record service runs in a container, not in a Worker, so it has no R2 binding. It signs
each request itself (AWS Signature Version 4, which R2 takes) with an access key of its own
that may only read and write objects in the one bucket (docs/deploy.md). The standard
library is enough for two calls, GET and PUT, so no S3 package is added.

Keys follow storage.py, and a key that is not plain is refused before any call. A key is
letters, digits, ".", "_", "-" and "/" only, so it goes into the address as it is: there is
nothing to escape.

Whole or not at all: R2 keeps an object only once its whole body has arrived. A PUT carries
the body's SHA-256 inside the signature and its MD5 in Content-MD5, so a body that arrives
cut short or changed is refused and nothing appears under the key.

Only the runner talks to R2. The reading child never does: it gets a private copy of the one
file in a temporary folder, no environment (so no key), and no network (reading/isolate.py).
"""

import base64
import hashlib
import hmac
import http.client
import os
import shutil
import ssl
import tempfile
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO
from urllib.parse import urlsplit

from .storage import StorageError, check_key

READ_FOLDER_PREFIX = "hq-read-raw-"
"""A downloaded copy lives in a folder named like the reading folders (reading/isolate.py),
so the runner's start removes one that a killed runner left behind."""

_CHUNK = 1024 * 1024
_TIMEOUT_SECONDS = 60.0
_ALGORITHM = "AWS4-HMAC-SHA256"


@dataclass(frozen=True, slots=True)
class R2Settings:
    endpoint: str
    """https://<account id>.eu.r2.cloudflarestorage.com for a bucket in the EU jurisdiction."""
    bucket: str
    access_key_id: str
    secret_access_key: str = field(repr=False)
    """Never printed, never logged, never handed to the reading child."""
    region: str = "auto"
    """R2's own region name. Its S3 page says "auto"."""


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
    canonical form (our keys need no escaping), and there is no query."""
    amz_date = when.strftime("%Y%m%dT%H%M%SZ")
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
        **{k: v for k, v in headers.items()},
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


class R2Storage:
    """The same three calls as LocalStorage (storage.Storage), on one R2 bucket."""

    def __init__(self, settings: R2Settings, *, tls: ssl.SSLContext | None = None) -> None:
        parts = urlsplit(settings.endpoint)
        if parts.scheme not in {"https", "http"} or not parts.hostname:
            raise StorageError("the R2 address must be https://<host>")
        self.settings = settings
        self._https = parts.scheme == "https"
        self._host = parts.hostname
        self._port = parts.port
        self._host_header = parts.netloc
        self._tls = tls

    def _connection(self) -> http.client.HTTPConnection:
        if self._https:
            context = self._tls or ssl.create_default_context()
            return http.client.HTTPSConnection(
                self._host, self._port, timeout=_TIMEOUT_SECONDS, context=context
            )
        return http.client.HTTPConnection(self._host, self._port, timeout=_TIMEOUT_SECONDS)

    def _send(
        self,
        method: str,
        key: str,
        *,
        headers: Mapping[str, str],
        payload_sha256: str,
        body: BinaryIO | bytes | None = None,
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
        connection = self._connection()
        try:
            connection.request(method, path, body=body, headers=signed)
            return connection, connection.getresponse()
        except (OSError, http.client.HTTPException) as error:
            connection.close()
            raise StorageError(
                f"R2 could not be reached, or the call broke off ({type(error).__name__})"
            ) from None

    @contextmanager
    def local_copy(self, key: str) -> Iterator[Path]:
        """Downloads the object to a private temporary file, for as long as the block runs.
        The folder is the runner's alone (0700), and it is removed after, whatever happens."""
        check_key(key)
        folder = Path(tempfile.mkdtemp(prefix=READ_FOLDER_PREFIX))
        try:
            path = folder / "raw"
            connection, answer = self._send(
                "GET", key, headers={}, payload_sha256=hashlib.sha256(b"").hexdigest()
            )
            try:
                if answer.status == 404:
                    raise StorageError("the stored copy is missing")
                if answer.status != 200:
                    raise StorageError(f"R2 answered {answer.status} to a read")
                handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(handle, "wb") as file:
                    while chunk := answer.read(_CHUNK):
                        file.write(chunk)
            except (OSError, http.client.HTTPException) as error:
                raise StorageError(
                    f"the stored copy could not be read ({type(error).__name__})"
                ) from None
            finally:
                connection.close()
            yield path
        finally:
            shutil.rmtree(folder, ignore_errors=True)

    def _put(self, key: str, body: BinaryIO | bytes, sha256: str, md5: str, size: int) -> None:
        connection, answer = self._send(
            "PUT",
            key,
            headers={"content-length": str(size), "content-md5": md5},
            payload_sha256=sha256,
            body=body,
        )
        try:
            answer.read()
            if answer.status != 200:
                raise StorageError(f"R2 answered {answer.status} to a write")
        except (OSError, http.client.HTTPException) as error:
            raise StorageError(f"R2 did not confirm the write ({type(error).__name__})") from None
        finally:
            connection.close()

    def put_text(self, key: str, text: str) -> None:
        check_key(key)
        data = text.encode("utf-8")
        md5 = base64.b64encode(hashlib.md5(data, usedforsecurity=False).digest()).decode("ascii")
        self._put(key, data, hashlib.sha256(data).hexdigest(), md5, len(data))

    def put_file(self, key: str, source: Path) -> None:
        check_key(key)
        sha256, md5, size = _hashes(source)
        with source.open("rb") as file:
            self._put(key, file, sha256, md5, size)
