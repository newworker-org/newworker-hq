"""Where raw files and their parsed text are kept.

A key is a plain relative path such as "brains/<brain id>/raw/<sha256>". The database keeps
the key (record.storage_key for the raw copy, record.text_key for the text), never a full path.
So the folder on a laptop can move, and R2 can take its place later behind the same interface.

The layout, shared with the access service (services/access/src/storage-keys.ts):
  brains/<brain id>/raw/<sha256>                       the file exactly as it arrived
  brains/<brain id>/up/<upload id>                     a file sent in parts by the screen
  brains/<brain id>/view/<record id>/<view sha256>.<html|json>  the file's view for the screen
      (Dosyalar, D-F3): cleaned HTML of a Word file, or the JSON of `fileViewReply` for a grid or
      slides. The SHA-256 is the view's own. The record's `meta.view_key` points at it.
  brains/<brain id>/text/<record id>/<text sha256>.txt  the reader's text, UTF-8. Passage
      offsets count characters (Unicode code points) of this text, not bytes and not UTF-16
      units. The text's own SHA-256 is in the key, so two reads of one record never overwrite
      each other's text: the record points at the text its passages were cut from.
"""

import os
import re
import tempfile
from collections.abc import Iterator
from contextlib import AbstractContextManager, contextmanager
from pathlib import Path
from typing import Protocol

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_SHA256 = re.compile(r"[0-9a-f]{64}")
_PART = re.compile(r"[A-Za-z0-9._-]+")


class StorageError(Exception):
    """A key that is not plain, or a file that is not there. The message says which. The
    record fails for good: asking again gives the same answer."""


class StorageUnavailable(Exception):
    """The store could not answer now: the network, a time limit, or an answer such as 503,
    429 or 403. Not a StorageError on purpose: the runner gives the task back and tries again
    later (Runner._after_error), and the record does not fail for it."""


def raw_key(brain_id: str, sha256: str) -> str:
    if not _UUID.fullmatch(brain_id) or not _SHA256.fullmatch(sha256):
        raise StorageError("a raw key needs a Brain id and a SHA-256 in small hex letters")
    return f"brains/{brain_id}/raw/{sha256}"


def text_key(brain_id: str, record_id: str, text_sha256: str) -> str:
    if (
        not _UUID.fullmatch(brain_id)
        or not _UUID.fullmatch(record_id)
        or not _SHA256.fullmatch(text_sha256)
    ):
        raise StorageError("a text key needs a Brain id, a record id and the text's SHA-256")
    return f"brains/{brain_id}/text/{record_id}/{text_sha256}.txt"


def view_key(brain_id: str, record_id: str, view_sha256: str, ext: str) -> str:
    if (
        not _UUID.fullmatch(brain_id)
        or not _UUID.fullmatch(record_id)
        or not _SHA256.fullmatch(view_sha256)
        or ext not in ("html", "json")
    ):
        raise StorageError(
            "a view key needs a Brain id, a record id, the view's SHA-256 and html or json"
        )
    return f"brains/{brain_id}/view/{record_id}/{view_sha256}.{ext}"


def up_key(brain_id: str, upload_id: str) -> str:
    if not _UUID.fullmatch(brain_id) or not _UUID.fullmatch(upload_id):
        raise StorageError("an upload key needs a Brain id and an upload id")
    return f"brains/{brain_id}/up/{upload_id}"


def check_key(key: str) -> str:
    """A key is parts of letters, digits, ".", "_" and "-", joined by "/". Nothing else.

    No part is "." or "..", so a key never climbs out of the store.
    """
    parts = key.split("/")
    # fullmatch, not match: "$" in a pattern also matches before a final newline.
    if not key or any(not _PART.fullmatch(p) or p in {".", ".."} for p in parts):
        raise StorageError("this storage key is not a plain relative path")
    return key


class Storage(Protocol):
    def local_copy(self, key: str) -> AbstractContextManager[Path]:
        """A path on this machine that holds the file under `key`, for as long as the block
        runs. The local folder gives its own file. R2 will download to a temporary file."""
        ...

    def put_text(self, key: str, text: str) -> None:
        """Keeps `text` under `key` as UTF-8, whole or not at all."""
        ...

    def put_file(self, key: str, source: Path) -> None:
        """Keeps a copy of the file at `source` under `key`, whole or not at all."""
        ...


class LocalStorage:
    """A folder on this machine: STORAGE_DIR, by default .storage/ in the repository root."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def path_of(self, key: str) -> Path:
        path = (self.root / check_key(key)).resolve()
        if not path.is_relative_to(self.root):
            # A part of the key is a link that leads out of the store.
            raise StorageError("this storage key leads out of the store")
        return path

    @contextmanager
    def local_copy(self, key: str) -> Iterator[Path]:
        path = self.path_of(key)
        if not path.is_file():
            raise StorageError("the stored copy is missing")
        yield path

    def _write(self, key: str, write: "WriteTo") -> None:
        path = self.path_of(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        handle, temp = tempfile.mkstemp(dir=path.parent, prefix=".part-")
        try:
            with os.fdopen(handle, "wb") as file:
                write(file)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp, path)
        except BaseException:
            Path(temp).unlink(missing_ok=True)
            raise

    def put_text(self, key: str, text: str) -> None:
        data = text.encode("utf-8")
        self._write(key, lambda file: file.write(data))

    def put_file(self, key: str, source: Path) -> None:
        def copy(file: "BinaryFile") -> None:
            with source.open("rb") as origin:
                while chunk := origin.read(1024 * 1024):
                    file.write(chunk)

        self._write(key, copy)


class BinaryFile(Protocol):
    def write(self, data: bytes, /) -> int: ...


class WriteTo(Protocol):
    def __call__(self, file: BinaryFile, /) -> object: ...
