"""From the reader's and the runner's plain words to a reason code.

Since contract PR 2 `record.meta.reason`, `record_part.reason` and `run_step.reason` hold a code
of REASON_CODES (packages/contracts/src/values.ts), never words: the screens show the code.
The reader keeps its words (`ReadResult.reason`: the archive tests compare them by prefix), and
the words stay in the task's handover and in `run_step.error`. They never hold a quote from the
file. Only the code goes on the record.

The list below is the part of REASON_CODES this service writes for a file it reads. The fetcher
writes its own codes (fetching/guard.py), which pass through here unchanged.
"""

import re

CODES_USED = (
    "too_large",
    "no_text",
    "needs_ocr",
    "password",
    "damaged",
    "unsupported",
    "timeout",
    "hash_mismatch",
    "duplicate",
    "not_text_or_pdf",
    "other",
)
"""Pinned by tests/test_reasons.py against REASON_CODES in values.ts."""

PASS_THROUGH = frozenset(
    {
        *CODES_USED,
        "robots",
        "never_listed",
        "never_load",
        "refused_address",
        "credentials_in_address",
        "network_error",
        "http_error",
        "too_many_redirects",
        "encoded",
        "seen",
        "moved",
    }
)
"""Words that already are a code are kept as they are."""

# (start of the words, code), checked in order, case-insensitive. The reader's own words open
# with a short label ("too large: ...", "damaged: ..."), so a prefix is enough.
_PREFIXES: tuple[tuple[str, str], ...] = (
    ("too large", "too_large"),
    ("too slow", "timeout"),
    ("empty", "no_text"),
    ("password-protected", "password"),
    ("damaged", "damaged"),
    # Office files and archives built to attack the reader (a DTD, a zip bomb, one sheet under
    # two tabs): refused for what they are inside, so they are damaged for our purpose.
    ("refused", "damaged"),
    ("a kind we do not read", "unsupported"),
    ("a picture", "needs_ocr"),
    ("a scan", "needs_ocr"),
    ("not a file", "unsupported"),
)

_CONTAINS: tuple[tuple[re.Pattern[str], str], ...] = (
    # What the runner says about the child (reading/isolate.py).
    (re.compile(r"reading took longer than"), "timeout"),
    (re.compile(r"needed more memory"), "too_large"),
    (re.compile(r"stopped by the system, most likely for memory"), "too_large"),
    (re.compile(r"answer (is|was) too large|answer was larger than the cap"), "too_large"),
    (re.compile(r"the reader crashed"), "damaged"),
    (re.compile(r"SHA-256 differs|hash claim"), "hash_mismatch"),
    (re.compile(r"^tried \d+ times"), "timeout"),
)


def code_of(words: str | None, state: str | None = None) -> str | None:
    """The reason code for the reader's or the runner's words. None when there is nothing to
    say: a file that was read has no reason. A state of `needs_ocr` is always `needs_ocr`.
    Anything this does not know is `other`."""
    if state == "needs_ocr":
        return "needs_ocr"
    if words is None or not words.strip():
        return None if state in (None, "parsed") else "other"
    said = words.strip()
    if said in PASS_THROUGH:
        return said
    low = said.lower()
    for start, code in _PREFIXES:
        if low.startswith(start):
            return code
    for pattern, code in _CONTAINS:
        if pattern.search(said):
            return code
    return "other"
