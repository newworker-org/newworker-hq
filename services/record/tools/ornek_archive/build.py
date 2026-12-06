"""Writes the files of a plan, then puts the key together from what the writers report."""

import os
import platform
import shutil
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from . import manifest as mf
from .expect import PROFILES, expectation, limits
from .model import FileResult, FileSpec, Placement
from .plan import Plan
from .world import PiiItem
from .writers import write_file

MIME = {
    "pdf_text": "application/pdf", "pdf_scan": "application/pdf", "pdf_mixed": "application/pdf",
    "pdf_password": "application/pdf", "pdf_damaged": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "rtf": "application/rtf", "csv": "text/csv", "txt": "text/plain", "hidden": "text/plain",
    "eml": "message/rfc822", "md": "text/markdown", "html": "text/html",
    "html_fragment": "text/html", "png": "image/png", "zip": "application/zip",
    "empty": "text/plain",
}  # fmt: skip


def _work(args: tuple[FileSpec, str, str, int]) -> FileResult:
    spec, root, tmp, seed = args
    return write_file(spec, Path(root) / spec.path, Path(tmp), seed)


def write_all(plan: Plan, out: Path, jobs: int) -> dict[str, FileResult]:
    tmp = out / ".tmp"
    tmp.mkdir(parents=True, exist_ok=True)
    todo = [s for s in plan.specs if not s.duplicate_of]
    todo.sort(key=lambda s: (-s.est_bytes, s.path))
    work = [(s, str(out), str(tmp), plan.seed) for s in todo]
    results: dict[str, FileResult] = {}
    if jobs <= 1:
        for item in work:
            results[item[0].path] = _work(item)
    else:
        with ProcessPoolExecutor(max_workers=jobs) as pool:
            for result in pool.map(_work, work, chunksize=4):
                results[result.path] = result
    for spec in plan.specs:  # exact duplicates: the same bytes under another path
        if spec.duplicate_of:
            src = results[spec.duplicate_of]
            shutil.copyfile(out / spec.duplicate_of, out / spec.path)
            stamp = spec.file_date.timestamp()
            os.utime(out / spec.path, (stamp, stamp))
            results[spec.path] = FileResult(
                spec.path, src.bytes, src.sha256, src.pages, src.deterministic, list(src.placements)
            )
    shutil.rmtree(tmp, ignore_errors=True)
    return results


def _flat(
    spec: FileSpec, result: FileResult, prefix: str = ""
) -> list[tuple[str, FileSpec, FileResult]]:
    out: list[tuple[str, FileSpec, FileResult]] = []
    for sub_spec, sub in zip(spec.members, result.members, strict=True):
        name = prefix + sub_spec.path
        out.append((name, sub_spec, sub))
        out += _flat(sub_spec, sub, name + "/")
    return out


def _pair(kind: str, nbytes: int, **flags: bool) -> mf.ExpectPair:
    made = {p: expectation(kind, nbytes, p, **flags) for p in PROFILES}
    return mf.ExpectPair(
        now=mf.ExpectOne(
            intake=made["now"].intake, state=made["now"].state, reason=made["now"].reason
        ),
        after_f1_f2=mf.ExpectOne(
            intake=made["after_f1_f2"].intake,
            state=made["after_f1_f2"].state,
            reason=made["after_f1_f2"].reason,
        ),
    )


def assemble(plan: Plan, results: dict[str, FileResult]) -> mf.Manifest:
    world = plan.world
    sources: dict[str, list[mf.Source]] = {}
    pii_rows: list[mf.Pii] = []
    file_facts: dict[str, set[str]] = {}
    file_pii: dict[str, set[str]] = {}
    next_pii = [world._pii_n]

    def take(path: str, member: str | None, placements: list[Placement], clone: bool) -> None:
        for p in placements:
            where: dict[str, int | str] = dict(p.where)
            key = path if member is None else f"{path}::{member}"
            if p.kind == "fact":
                src = mf.Source(
                    file=path, where=where, written=p.written, text=p.text, in_zip=member
                )
                sources.setdefault(p.id, []).append(src)
                file_facts.setdefault(key, set()).add(p.id)
                continue
            item = world.pii[p.id]
            pid = p.id
            if clone:
                next_pii[0] += 1
                pid = f"p-{next_pii[0]:05d}"
                world.pii[pid] = PiiItem(
                    pid, item.company, item.type, item.value, item.decoy, item.why
                )
            pii_rows.append(mf.Pii(
                id=pid, type=item.type, value=item.value, written=p.written, file=path, where=where,
                context=p.text, decoy=item.decoy, why=item.why, in_zip=member,
            ))  # fmt: skip
            file_pii.setdefault(key, set()).add(pid)

    entries: list[mf.FileEntry] = []
    total_bytes = total_pages = 0
    for spec in plan.specs:
        res = results[spec.path]
        take(spec.path, None, res.placements, clone=bool(spec.duplicate_of))
        members: list[mf.Member] = []
        for name, sub_spec, sub in _flat(spec, res):
            take(spec.path, name, sub.placements, clone=False)
            key = f"{spec.path}::{name}"
            members.append(mf.Member(
                path=name, kind=sub_spec.kind, mime=MIME[sub_spec.kind], bytes=sub.bytes,
                sha256=sub.sha256, file_date=sub_spec.file_date.isoformat(), pages=sub.pages,
                expect=_pair(sub_spec.kind, sub.bytes),
                facts=sorted(file_facts.get(key, ())), pii=sorted(file_pii.get(key, ())),
            ))  # fmt: skip
        total_bytes += res.bytes
        total_pages += res.pages
        entries.append(mf.FileEntry(
            path=spec.path, name_form=spec.name_form, company=spec.company, kind=spec.kind,
            mime=MIME[spec.kind], bytes=res.bytes, sha256=res.sha256,
            deterministic=res.deterministic, file_date=spec.file_date.isoformat(), pages=res.pages,
            doc_kind_hint=spec.hint, password=spec.password, in_zip=None, members=members,
            duplicate_of=spec.duplicate_of, near_duplicate_of=spec.near_duplicate_of,
            expect=_pair(spec.kind, res.bytes, never_load=bool(spec.never_load),
                         duplicate=bool(spec.duplicate_of)),
            facts=sorted(file_facts.get(spec.path, ())), pii=sorted(file_pii.get(spec.path, ())),
        ))  # fmt: skip
    entries.sort(key=lambda e: e.path)
    pii_rows.sort(key=lambda p: p.id)
    for found in sources.values():
        found.sort(key=lambda s: (s.file, s.in_zip or "", str(sorted(s.where.items()))))

    facts = [
        mf.Fact(
            id=f.id, company=f.company, thing=f.thing, attribute=f.attribute, value=f.value,
            unit=f.unit, area=f.area, valid_from=f.valid_from, valid_to=f.valid_to,
            sources=sources.get(f.id, []),
        )
        for f in world.facts.values()
    ]  # fmt: skip
    clash_group_of = {k: g for g, ids in world.clash_groups.items() for k in ids}
    clashes = [
        mf.Clash(id=k, a=a, b=b, overlap=mf.Overlap.model_validate({"from": start, "to": end}), group=clash_group_of.get(k))
        for k, a, b, start, end in world.clashes
    ]  # fmt: skip
    ordinary = _ordinary(entries)
    sets = plan.sets
    sets["ordinary_50"] = ordinary
    risky = Counter(f.area for f in world.facts.values())
    real = [p for p in pii_rows if not p.decoy]
    plants = mf.Plants(
        corroborations=len(world.corroborations), updates=len(world.updates), clashes=len(clashes),
        clash_groups=len(world.clash_groups), risky_P=risky["P"], risky_Y=risky["Y"],
        duplicates=len(world.duplicates), near_duplicates=len(world.near_duplicates),
        never_load=len(world.never_load), pii=len(real), decoys=len(pii_rows) - len(real),
        hostile=len(world.hostile),
    )  # fmt: skip
    return mf.Manifest(
        schema="ornek-archive/1",
        generator=mf.Generator(seed=plan.seed, size=plan.size.name, python=platform.python_version(), zlib=zlib.ZLIB_VERSION),
        limits=mf.Limits(now=mf.LimitSet(**limits("now")), after_f1_f2=mf.LimitSet(**limits("after_f1_f2"))),  # type: ignore[arg-type]
        companies=[mf.Company(id=c.id, name=c.name, slug=c.slug, folder=c.folder) for c in plan.companies],
        totals=mf.Totals(
            files=len(entries), bytes=total_bytes, pages=total_pages,
            by_kind=dict(sorted(Counter(e.kind for e in entries).items())),
            by_expect_now=dict(sorted(Counter(f"{e.expect.now.intake}/{e.expect.now.state}" for e in entries).items())),
            plants=plants,
        ),  # fmt: skip
        sets=mf.Sets(**sets),
        files=entries,
        things=[mf.Thing(id=t.id, company=t.company, name=t.name, type=t.type, area=t.area) for t in world.things.values()],
        facts=facts,
        corroborations=[mf.Corroboration(fact=f, files=sorted({s.file for s in sources[f]})) for f, _ in world.corroborations],
        updates=[mf.Update(id=f"u-{i + 1}", old=o, new=n, closes_on=c, group=g) for i, (o, n, c, g) in enumerate(world.updates)],
        clashes=clashes,
        clash_groups=[mf.ClashGroup(id=g, files=world.clash_group_files[g], clashes=ids) for g, ids in world.clash_groups.items()],
        duplicates=[mf.Duplicate(file=f, same_as=s) for f, s in world.duplicates],
        near_duplicates=[mf.NearDuplicate(file=f, older=o, changed_facts=c) for f, o, c in world.near_duplicates],
        never_load=[mf.NeverLoad(file=f, matched=m) for f, m in world.never_load],
        pii=pii_rows,
        hostile=[mf.Hostile(file=f, lines=lines) for f, lines in world.hostile],
        not_covered=[mf.NotCovered(**n) for n in plan.not_covered],
    )  # fmt: skip


def _ordinary(entries: list[mf.FileEntry]) -> list[str]:
    """Up to 50 small files, mixed kinds, all expected to be read."""
    by_kind: dict[str, list[str]] = {}
    for e in entries:
        ok = (
            e.expect.now.intake == "kept" and e.expect.now.state == "parsed" and e.bytes < 5_000_000
        )
        if ok and e.kind != "zip":
            by_kind.setdefault(e.kind, []).append(e.path)
    picked: list[str] = []
    while len(picked) < 50 and any(by_kind.values()):
        for kind in sorted(by_kind):
            if by_kind[kind] and len(picked) < 50:
                picked.append(by_kind[kind].pop(0))
    return sorted(picked)
