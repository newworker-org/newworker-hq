"""ZIP files whose members are written to a temporary file first, then streamed in."""

import shutil
import zipfile
from datetime import datetime
from pathlib import Path

from ..model import FileResult, FileSpec
from .common import Out, as_io


def write_zip(out: Out, spec: FileSpec, tmp: Path, make_member: "MemberWriter") -> list[FileResult]:
    results: list[FileResult] = []
    with zipfile.ZipFile(as_io(out), "w") as zf:
        for index, member in enumerate(spec.members):
            temp = tmp / f"{abs(hash_name(spec.path))}-{index}"
            result = make_member(member, temp)
            results.append(result)
            when: datetime = member.file_date
            info = zipfile.ZipInfo(
                member.path, (when.year, when.month, when.day, when.hour, when.minute, when.second)
            )
            info.compress_type = zipfile.ZIP_DEFLATED
            with zf.open(info, "w", force_zip64=True) as target, temp.open("rb") as source:
                shutil.copyfileobj(source, target, 1 << 20)
            temp.unlink()
    return results


def hash_name(name: str) -> int:
    """A stable number from a name (not hash(): that changes between runs)."""
    value = 0
    for char in name:
        value = (value * 131 + ord(char)) % 2_147_483_647
    return value


from collections.abc import Callable  # noqa: E402

MemberWriter = Callable[[FileSpec, Path], FileResult]
