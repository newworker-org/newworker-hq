"""What each file should end as, worked out from the file's own facts. The reader never runs here.

The limits come from the reader's own `Limits` and from config/exam-folders.yaml, so they stay
in step with the code they describe.
"""

from dataclasses import dataclass
from pathlib import Path

import yaml

from record_service.reader.result import Limits

REPO = Path(__file__).resolve().parents[4]
PROFILES = ("now", "after_f1_f2")
GIB2 = 2 * 1024 * 1024 * 1024


@dataclass(frozen=True)
class Expect:
    intake: str
    state: str
    reason: str | None


def never_load_names() -> list[str]:
    data = yaml.safe_load((REPO / "config" / "exam-folders.yaml").read_text(encoding="utf-8"))
    return [str(n).lower() for n in data["never_load"]]


def limits(profile: str) -> dict[str, int | None]:
    base = Limits()
    if profile == "now":
        return {
            "max_file_bytes": base.max_bytes,
            "max_drop_files": 500,
            "max_pages": base.max_pages,
        }
    return {"max_file_bytes": GIB2, "max_drop_files": None, "max_pages": base.max_pages}


def reader_outcome(kind: str, nbytes: int, profile: str) -> tuple[str, str | None]:
    """What `read_file` gives for a file of this kind and size, under the profile's limits."""
    if nbytes > (limits(profile)["max_file_bytes"] or 0):
        return "skipped", "too large"
    table: dict[str, tuple[str, str | None]] = {
        "pdf_scan": ("needs_ocr", "a scan"),
        "pdf_password": ("skipped", "password-protected"),
        "pdf_damaged": ("skipped", "damaged"),
        "png": ("needs_ocr", "a picture"),
        "rtf": ("skipped", "a kind we do not read"),
        "empty": ("skipped", "empty"),
    }
    if kind == "zip":
        # Under `now` a ZIP is a kind the reader skips. Later the browser opens it and its
        # members are the files, so the ZIP itself counts as read.
        return ("skipped", "a kind we do not read") if profile == "now" else ("parsed", None)
    return table.get(kind, ("parsed", None))


def expectation(
    kind: str, nbytes: int, profile: str, *, never_load: bool = False, duplicate: bool = False
) -> Expect:
    state, reason = reader_outcome(kind, nbytes, profile)
    if never_load:
        intake = "never_load"
    elif kind == "hidden":
        intake = "left_out"
    elif duplicate:
        intake = "seen"
    elif nbytes > (limits(profile)["max_file_bytes"] or 0):
        intake = "too_large"
    else:
        intake = "kept"
    return Expect(intake, state, reason)
