"""The key, as pydantic models. No file contents in it, only what is planted and where."""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Generator(_M):
    seed: int
    size: str
    python: str
    zlib: str


class LimitSet(_M):
    max_file_bytes: int
    max_drop_files: int | None
    max_pages: int


class Limits(_M):
    now: LimitSet
    after_f1_f2: LimitSet


class Company(_M):
    id: str
    name: str
    slug: str
    folder: str


class Plants(_M):
    corroborations: int
    updates: int
    clashes: int
    clash_groups: int
    risky_P: int
    risky_Y: int
    duplicates: int
    near_duplicates: int
    never_load: int
    pii: int
    decoys: int
    hostile: int


class Totals(_M):
    files: int
    bytes: int
    pages: int
    by_kind: dict[str, int]
    by_expect_now: dict[str, int]
    plants: Plants


class Sets(_M):
    ten_page_pdf: list[str]
    ordinary_50: list[str]
    one_gb: list[str]
    long_pdf: list[str]


class ExpectOne(_M):
    intake: str
    state: str
    reason: str | None


class ExpectPair(_M):
    now: ExpectOne
    after_f1_f2: ExpectOne


class Member(_M):
    path: str  # the name inside the ZIP; an inner ZIP's members are "inner.zip/name"
    kind: str
    mime: str
    bytes: int
    sha256: str
    file_date: str
    pages: int
    expect: ExpectPair
    facts: list[str]
    pii: list[str]


class FileEntry(_M):
    path: str
    name_form: str
    company: str
    kind: str
    mime: str
    bytes: int
    sha256: str
    deterministic: bool
    file_date: str
    pages: int
    doc_kind_hint: str
    password: str | None
    in_zip: str | None
    members: list[Member]
    duplicate_of: str | None
    near_duplicate_of: str | None
    expect: ExpectPair
    facts: list[str]
    pii: list[str]


class Thing(_M):
    id: str
    company: str
    name: str
    type: str
    area: str


class Source(_M):
    file: str
    where: dict[str, Any]
    written: str
    text: str
    in_zip: str | None = None


class Fact(_M):
    id: str
    company: str
    thing: str
    attribute: str
    value: str
    unit: str
    area: str
    valid_from: str
    valid_to: str | None
    sources: list[Source]


class Corroboration(_M):
    fact: str
    files: list[str]


class Update(_M):
    id: str
    old: str
    new: str
    closes_on: str
    group: str


class Overlap(_M):
    from_: str = Field(alias="from")
    to: str | None


class Clash(_M):
    id: str
    a: str
    b: str
    overlap: Overlap
    group: str | None


class ClashGroup(_M):
    id: str
    files: list[str]
    clashes: list[str]


class Duplicate(_M):
    file: str
    same_as: str


class NearDuplicate(_M):
    file: str
    older: str
    changed_facts: list[str]


class NeverLoad(_M):
    file: str
    matched: str


class Pii(_M):
    id: str
    type: str
    value: str
    written: str
    file: str
    where: dict[str, Any]
    context: str
    decoy: bool
    why: str | None
    in_zip: str | None = None


class Hostile(_M):
    file: str
    lines: list[str]


class NotCovered(_M):
    kind: str
    reason: str


class Manifest(_M):
    schema_: str = Field(alias="schema")
    generator: Generator
    limits: Limits
    companies: list[Company]
    totals: Totals
    sets: Sets
    files: list[FileEntry]
    things: list[Thing]
    facts: list[Fact]
    corroborations: list[Corroboration]
    updates: list[Update]
    clashes: list[Clash]
    clash_groups: list[ClashGroup]
    duplicates: list[Duplicate]
    near_duplicates: list[NearDuplicate]
    never_load: list[NeverLoad]
    pii: list[Pii]
    hostile: list[Hostile]
    not_covered: list[NotCovered]
