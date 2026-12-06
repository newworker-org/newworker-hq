"""Helpers for the archive tests: unpack a ZIP member, even inside another ZIP."""

import io
import zipfile
from pathlib import Path

from ornek_archive.manifest import Manifest

from record_service.reader.core import read_file
from record_service.reader.result import ReadResult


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


def read_all(out: Path, manifest: Manifest, tmp: Path) -> dict[str, ReadResult]:
    """Every file, and every ZIP member as "zip path::member"."""
    results: dict[str, ReadResult] = {}
    for entry in manifest.files:
        results[entry.path] = read_file(out / entry.path, name=Path(entry.path).name)
        for member in entry.members:
            if member.kind == "zip":
                continue
            target = tmp / f"member-{len(results)}" / Path(member.path).name
            target.parent.mkdir(parents=True)
            target.write_bytes(member_bytes(out / entry.path, member.path))
            results[f"{entry.path}::{member.path}"] = read_file(target, name=target.name)
    return results
