"""A stand-in for R2's S3 API, on 127.0.0.1, in memory. Only for tests. Our own code, so no
package and no licence to check: the standard library's http.server.

It does what the record service relies on, the way R2 says it does: GET and PUT of one
object, a request signed with the bucket's key (AWS Signature Version 4), a body whose
SHA-256 and MD5 must match what the request said, and an object that appears only once its
whole body has arrived. A test can cut the next upload off halfway.

The signature is checked with record_service.r2.sign itself, so this cannot catch a mistake
in the signing. tests/test_r2.py checks sign against Amazon's own published example.
"""

import base64
import hashlib
import hmac
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from record_service.r2 import R2Settings, sign

BUCKET = "ornek-hq-files"
KEY_ID = "ornek-key-id"
SECRET = "ornek-secret-not-real"


@dataclass
class FakeR2:
    endpoint: str = ""
    objects: dict[str, bytes] = field(default_factory=dict)
    seen: list[tuple[str, str]] = field(default_factory=list)
    cut_next_put: bool = False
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
            self.end_headers()
            self.wfile.write(body)

        def _key(self) -> str | None:
            prefix = f"/{BUCKET}/"
            return self.path.removeprefix(prefix) if self.path.startswith(prefix) else None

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
            if head != "AWS4-HMAC-SHA256" or key_id != KEY_ID or service != "s3":
                return False
            if day != when.strftime("%Y%m%d"):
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
            if key is None:
                return self._answer(404)
            if not self._signed(hashlib.sha256(b"").hexdigest()):
                return self._answer(403, b"<Error><Code>SignatureDoesNotMatch</Code></Error>")
            with fake.lock:
                body = fake.objects.get(key)
            if body is None:
                return self._answer(404, b"<Error><Code>NoSuchKey</Code></Error>")
            self._answer(200, body)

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


@contextmanager
def fake_r2() -> Iterator[FakeR2]:
    fake = FakeR2()
    server = ThreadingHTTPServer(("127.0.0.1", 0), _handler(fake))
    fake.endpoint = f"http://127.0.0.1:{server.server_address[1]}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield fake
    finally:
        server.shutdown()
        server.server_close()
