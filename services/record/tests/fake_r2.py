"""A stand-in for R2's S3 API, on 127.0.0.1, in memory. Only for tests. Our own code, so no
package and no licence to check: the standard library's http.server.

It does what the record service relies on, the way R2 says it does: GET and PUT of one
object, a request signed with the bucket's key (AWS Signature Version 4) for R2's own region
"auto" and the service "s3", a body whose SHA-256 and MD5 must match what the request said,
and an object that appears only once its whole body has arrived.

A test can make it misbehave: answer the next requests with given statuses (503, 429, 403,
a redirect), cut the next upload off halfway, wait before it answers, send a body one byte
at a time, or never answer at all.

The signature is checked with record_service.r2.sign itself, so a mistake shared by both
sides cannot be seen here. tests/test_r2.py pins sign to Amazon's own published examples.
"""

import base64
import hashlib
import hmac
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from record_service.r2 import R2Settings, sign

BUCKET = "ornek-hq-files"
KEY_ID = "0123456789abcdef0123456789abcdef"
SECRET = "f" * 24 + "0123456789abcdef" * 2 + "e" * 8
"""Fake, in the shape R2 gives: 32 and 64 small hex letters."""


@dataclass
class FakeR2:
    endpoint: str = ""
    objects: dict[str, bytes] = field(default_factory=dict)
    seen: list[tuple[str, str]] = field(default_factory=list)
    statuses: list[int] = field(default_factory=list)
    """Answers for the next requests, in order, before any is served for real."""
    cut_next_put: bool = False
    delay_seconds: float = 0.0
    """How long each request waits before it is answered."""
    trickle_seconds: float = 0.0
    """With a value, a GET sends its body one byte at a time, this far apart."""
    claims: dict[str, str] = field(default_factory=dict)
    """Object key -> the SHA-256 its custom metadata `sha256` claims, answered as a header."""
    stall: bool = False
    """Never answer: read the request and wait."""
    lock: threading.Lock = field(default_factory=threading.Lock)

    def settings(self, secret: str = SECRET) -> R2Settings:
        return R2Settings(
            endpoint=self.endpoint, bucket=BUCKET, access_key_id=KEY_ID, secret_access_key=secret
        )


def _handler(fake: FakeR2) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: object) -> None:
            pass

        def _answer(self, status: int, body: bytes = b"") -> None:
            self.send_response(status)
            self.send_header("content-length", str(len(body)))
            if 300 <= status < 400:
                self.send_header("location", "http://127.0.0.1:9/elsewhere")
            self.end_headers()
            self.wfile.write(body)

        def _key(self) -> str | None:
            prefix = f"/{BUCKET}/"
            return self.path.removeprefix(prefix) if self.path.startswith(prefix) else None

        def _misbehave(self) -> bool:
            """True when this request was answered (or left hanging) by a test's wish."""
            if fake.stall:
                time.sleep(30)
                self.close_connection = True
                return True
            if fake.delay_seconds:
                time.sleep(fake.delay_seconds)
            with fake.lock:
                status = fake.statuses.pop(0) if fake.statuses else None
            if status is not None:
                self._answer(status, b"<Error><Code>Ornek</Code></Error>")
                return True
            return False

        def _signed(self, payload_sha256: str) -> bool:
            auth = self.headers.get("authorization", "")
            try:
                head, rest = auth.split(" ", 1)
                parts = dict(p.strip().split("=", 1) for p in rest.split(","))
                key_id, day, region, service, _ = parts["Credential"].split("/")
                names = parts["SignedHeaders"].split(";")
                when = datetime.strptime(self.headers["x-amz-date"], "%Y%m%dT%H%M%SZ")
            except (KeyError, ValueError):
                return False
            if head != "AWS4-HMAC-SHA256" or key_id != KEY_ID:
                return False
            if region != "auto" or service != "s3" or day != when.strftime("%Y%m%d"):
                return False
            fixed = {"host", "x-amz-date", "x-amz-content-sha256"}
            if not fixed <= set(names):
                return False
            if self.headers.get("x-amz-content-sha256") != payload_sha256:
                return False
            mine = sign(
                method=self.command,
                host=self.headers["host"],
                path=self.path,
                headers={n: self.headers.get(n, "") for n in names if n not in fixed},
                payload_sha256=payload_sha256,
                when=when.replace(tzinfo=UTC),
                region=region,
                access_key_id=KEY_ID,
                secret_access_key=SECRET,
            )
            return hmac.compare_digest(mine["authorization"], auth)

        def do_GET(self) -> None:
            key = self._key()
            fake.seen.append(("GET", self.path))
            if self._misbehave():
                return
            if key is None:
                return self._answer(404)
            if not self._signed(hashlib.sha256(b"").hexdigest()):
                return self._answer(403, b"<Error><Code>SignatureDoesNotMatch</Code></Error>")
            with fake.lock:
                body = fake.objects.get(key)
            if body is None:
                return self._answer(404, b"<Error><Code>NoSuchKey</Code></Error>")
            claim = fake.claims.get(key)
            if not fake.trickle_seconds:
                self.send_response(200)
                self.send_header("content-length", str(len(body)))
                if claim is not None:
                    self.send_header("x-amz-meta-sha256", claim)
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(200)
            self.send_header("content-length", str(len(body)))
            if claim is not None:
                self.send_header("x-amz-meta-sha256", claim)
            self.end_headers()
            for byte in body:
                self.wfile.write(bytes([byte]))
                self.wfile.flush()
                time.sleep(fake.trickle_seconds)

        def do_PUT(self) -> None:
            key = self._key()
            fake.seen.append(("PUT", self.path))
            size = int(self.headers.get("content-length", "0"))
            if fake.cut_next_put:
                fake.cut_next_put = False
                self.rfile.read(size // 2)
                self.close_connection = True
                self.connection.close()
                return
            body = self.rfile.read(size)
            if self._misbehave():
                return
            if key is None:
                return self._answer(404)
            if len(body) != size or not self._signed(hashlib.sha256(body).hexdigest()):
                return self._answer(403, b"<Error><Code>SignatureDoesNotMatch</Code></Error>")
            md5 = base64.b64encode(hashlib.md5(body, usedforsecurity=False).digest()).decode()
            if self.headers.get("content-md5") != md5:
                return self._answer(400, b"<Error><Code>BadDigest</Code></Error>")
            with fake.lock:
                fake.objects[key] = body
            self._answer(200)

    return Handler


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False


@contextmanager
def fake_r2() -> Iterator[FakeR2]:
    fake = FakeR2()
    server = _Server(("127.0.0.1", 0), _handler(fake))
    fake.endpoint = f"http://127.0.0.1:{server.server_address[1]}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield fake
    finally:
        server.shutdown()
        server.server_close()
