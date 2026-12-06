"""One way to write any file: to `<name>.part`, hashing and counting as it goes, then renamed.

The sink has `write`, `tell` and `flush` and no `seek`, so `zipfile` writes its members with a
data descriptor and never goes back: every byte is hashed as it passes. No file is read back.
"""

import hashlib
import os
import shutil
from datetime import datetime
from pathlib import Path
from types import TracebackType


class Sink:
    def __init__(self, path: Path, when: datetime | None = None) -> None:
        self.path = path
        self._when = when
        self._part = path.with_name(path.name + ".part")
        self._hash = hashlib.sha256()
        self.size = 0
        path.parent.mkdir(parents=True, exist_ok=True)
        self._file = self._part.open("wb")

    def write(self, data: bytes | bytearray | memoryview) -> int:
        self._file.write(data)
        self._hash.update(data)
        self.size += len(data)
        return len(data)

    def tell(self) -> int:
        return self.size

    def flush(self) -> None:
        self._file.flush()

    def hexdigest(self) -> str:
        return self._hash.hexdigest()

    def close(self) -> None:
        if self._file.closed:
            return
        self._file.close()
        os.replace(self._part, self.path)
        if self._when is not None:
            stamp = self._when.timestamp()
            os.utime(self.path, (stamp, stamp))

    def abort(self) -> None:
        if not self._file.closed:
            self._file.close()
        self._part.unlink(missing_ok=True)

    def __enter__(self) -> "Sink":
        return self

    def __exit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        trace: TracebackType | None,
    ) -> None:
        if error is None:
            self.close()
        else:
            self.abort()


def write_text_whole(path: Path, text: str) -> None:
    """Write a small text file to `<name>.part`, then rename it into place."""
    part = path.with_name(path.name + ".part")
    part.write_text(text, encoding="utf-8")
    os.replace(part, path)


def copy_whole(source: Path, target: Path, when: datetime) -> None:
    """Copy a file to `<name>.part`, then rename it into place and give it its own date."""
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    try:
        shutil.copyfile(source, part)
        os.replace(part, target)
    except BaseException:
        part.unlink(missing_ok=True)
        raise
    stamp = when.timestamp()
    os.utime(target, (stamp, stamp))
