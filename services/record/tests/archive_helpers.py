"""Helpers for the archive tests: unpack a ZIP member, even inside another ZIP."""

import io
import zipfile
from pathlib import Path


def member_bytes(zip_path: Path, member: str) -> bytes:
    """`member` is "a/b.txt", or "inner.zip/name.txt" for a ZIP inside the ZIP."""
    archive = zipfile.ZipFile(zip_path)
    rest = member
    while True:
        if rest in archive.namelist():
            return archive.read(rest)
        head, _, tail = rest.partition(".zip/")
        if not tail:
            raise KeyError(member)
        archive = zipfile.ZipFile(io.BytesIO(archive.read(head + ".zip")))
        rest = tail
