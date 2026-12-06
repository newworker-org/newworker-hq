"""ZIP files whose members are written to a temporary file first, then streamed in."""

import os
import shutil
import tempfile
import zipfile
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from ..model import FileResult, FileSpec
from .common import Out, as_io


def write_zip(out: Out, spec: FileSpec, tmp: Path, make_member: "MemberWriter") -> list[FileResult]:
    results: list[FileResult] = []
    with zipfile.ZipFile(as_io(out), "w") as zf:
        for member in spec.members:
            handle, name = tempfile.mkstemp(dir=tmp, prefix="member-")  # unique in every process
            os.close(handle)
            temp = Path(name)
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


MemberWriter = Callable[[FileSpec, Path], FileResult]
