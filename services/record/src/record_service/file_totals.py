"""The running totals of a Brain's files per folder (Dosyalar, migration 0089; data.md "Running
totals of files"). The record service adds to them when a file is read into passages, and when a
fault is found or cleared: in the same piece of work as the change, as its last statement.

  - `add_file_totals(conn, brain, path, deltas)`: the low helper. One insert ... on conflict do
    update that adds the deltas to the row of `path` and of every folder above it, '' included.
  - `FileTrack` (made by `Store._tracked`): takes the file's stance (folder, bytes, level, fault)
    when the piece of work starts and again when it ends, and adds the difference.

The record service cannot read tasks of the Reader, so the writer says whether it started the
Reader's follow-up (`track.reading = True`): the only way a file it writes is `reading`. The
rules are those of api.md "FileLine.read_level" and "FileLine.health"; the access service's
`data/file-totals.ts` holds the same rules in SQL and the rebuild (`pnpm file:totals`) is the
count the two are held to. SQL takes parameters only.
"""

from dataclasses import dataclass
from typing import Any

FILE_ORIGINS = ("upload", "import", "share_link")
LISTED_STATES = ("received", "needs_ocr", "failed", "skipped")
FAULT_STATES = ("failed", "needs_ocr")
"""FILE_FAULTS without `partial`, which is a part that ended failed."""
LEVELS = ("listed", "searchable", "reading", "read")


@dataclass(frozen=True)
class Stance:
    path: str
    bytes: int
    level: str
    fault: bool


def folder_chain(path: str) -> list[str]:
    """'A/B' gives ['A/B', 'A', '']."""
    if path == "":
        return [""]
    parts = path.split("/")
    return [*("/".join(parts[:i]) for i in range(len(parts), 0, -1)), ""]


def level_of(state: str, has_passages: bool, reading: bool) -> str:
    if not has_passages and state in LISTED_STATES:
        return "listed"
    if reading:
        return "reading"
    return "read" if state == "read" else "searchable"


async def file_stance(
    conn: Any, brain: str, record_id: str, *, reading: bool = False
) -> Stance | None:
    """The stance of a record now, or None when it is not a counted file."""
    row = await conn.fetchrow(
        """select case when r.path is null or char_length(r.path) > 1000
                            or r.path ~ '(^/|/$|//)' or r.path ~ '[\\x01-\\x1f\\x7f]'
                       then '' else r.path end as path,
                  coalesce(r.bytes, 0) as bytes, r.state,
                  exists (select 1 from public.passage p
                           where p.brain_id = r.brain_id and p.record_id = r.id) as has_passages,
                  exists (select 1 from public.record_part rp
                           where rp.brain_id = r.brain_id and rp.record_id = r.id
                             and rp.state = 'failed') as part_failed
             from public.record r
            where r.id = $1 and r.brain_id = $2 and r.removed_at is null
              and r.origin = any($3::text[])""",
        record_id,
        brain,
        list(FILE_ORIGINS),
    )
    if row is None:
        return None
    return Stance(
        path=row["path"],
        bytes=int(row["bytes"]),
        level=level_of(row["state"], bool(row["has_passages"]), reading),
        fault=row["state"] in FAULT_STATES or bool(row["part_failed"]),
    )


async def add_file_totals(
    conn: Any,
    brain: str,
    path: str,
    *,
    files: int = 0,
    bytes: int = 0,  # noqa: A002
    listed: int = 0,
    searchable: int = 0,
    reading: int = 0,
    read: int = 0,
    faults: int = 0,
) -> None:
    """Adds the deltas to the row of `path` and of every folder above it, '' included."""
    if not any((files, bytes, listed, searchable, reading, read, faults)):
        return
    await conn.execute(
        """insert into public.file_total
             (brain_id, path, files, bytes, listed, searchable, reading, read, faults)
           select $1, p, greatest($3::int, 0), case when $3::int > 0 then greatest($4::bigint, 0) else 0 end,
                  case when $3::int > 0 then greatest($5::int, 0) else 0 end,
                  case when $3::int > 0 then greatest($6::int, 0) else 0 end,
                  case when $3::int > 0 then greatest($7::int, 0) else 0 end,
                  case when $3::int > 0 then greatest($8::int, 0) else 0 end,
                  case when $3::int > 0 then least(greatest($9::int, 0), $3::int) else 0 end
             from unnest($2::text[]) as p
           on conflict (brain_id, path) do update
              set files = greatest(file_total.files + $3::int, 0),
                  bytes = greatest(file_total.bytes + $4::bigint, 0),
                  listed = greatest(file_total.listed + $5::int, 0),
                  searchable = greatest(file_total.searchable + $6::int, 0),
                  reading = greatest(file_total.reading + $7::int, 0),
                  read = greatest(file_total.read + $8::int, 0),
                  faults = least(greatest(file_total.faults + $9::int, 0),
                                 greatest(file_total.files + $3::int, 0)),
                  updated_at = now()""",
        brain,
        folder_chain(path),
        files,
        bytes,
        listed,
        searchable,
        reading,
        read,
        faults,
    )


def _deltas(s: Stance, sign: int) -> dict[str, int]:
    out = {"files": sign, "bytes": sign * s.bytes, "faults": sign if s.fault else 0}
    out[s.level] = sign
    return out


async def change_file_totals(
    conn: Any, brain: str, before: Stance | None, after: Stance | None
) -> None:
    """The file's change as totals: `before` out of its folders, `after` into its folders."""
    if before is None and after is None:
        return
    if before is not None and after is not None and before.path == after.path:
        out, into = _deltas(before, -1), _deltas(after, 1)
        merged = {k: out.get(k, 0) + into.get(k, 0) for k in {*out, *into}}
        await add_file_totals(conn, brain, before.path, **merged)
        return
    if before is not None:
        await add_file_totals(conn, brain, before.path, **_deltas(before, -1))
    if after is not None:
        await add_file_totals(conn, brain, after.path, **_deltas(after, 1))


class FileTrack:
    """The stance of one record before and after a piece of work. `reading` is set by the writer
    that started the Reader's follow-up in this piece of work."""

    def __init__(self, conn: Any, brain: str, record_id: str | None) -> None:
        self.conn = conn
        self.brain = brain
        self.record_id = record_id
        self.reading = False
        self.before: Stance | None = None

    async def open(self) -> None:
        if self.record_id is None:
            return
        # The record's row is locked first, as the writers do, so the stance read is the one the
        # change starts from.
        await self.conn.fetchval(
            "select 1 from public.record where id = $1 and brain_id = $2 for update",
            self.record_id,
            self.brain,
        )
        self.before = await file_stance(self.conn, self.brain, self.record_id)

    async def close(self) -> None:
        if self.record_id is None:
            return
        after = await file_stance(self.conn, self.brain, self.record_id, reading=self.reading)
        await change_file_totals(self.conn, self.brain, self.before, after)
