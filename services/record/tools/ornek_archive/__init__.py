"""The Örnek test archive generator: fake company archives with a key that says what is in them.

`make` writes `<out>/files/<company>/...` (what a company drops) and `<out>/exam/manifest.json`
(the key). The folder `exam` is on the never-load list, so the key is never loaded by mistake.
"""

import json
import random
import shutil
from dataclasses import dataclass, field
from pathlib import Path

from .build import assemble, write_all
from .expect import REPO, never_load_names
from .manifest import Manifest
from .plan import Plan, build_plan
from .sizes import SIZES
from .writers.sink import write_text_whole


class ArchiveError(Exception):
    """A refusal, in one plain line."""


@dataclass
class Report:
    checked: int
    problems: list[str] = field(default_factory=list)


def plan_bytes(plan: Plan) -> int:
    return sum(s.est_bytes for s in plan.specs if not s.duplicate_of) + sum(
        s.est_bytes for s in plan.specs if s.duplicate_of
    )


def check_out(out: Path, plan: Plan | None, dry_run: bool) -> None:
    """Refuse an unsafe `--out` before anything is written."""
    target = out.resolve()
    try:
        target.relative_to(REPO)
    except ValueError:
        pass
    else:
        raise ArchiveError(
            f"refused: {out} is inside the repository ({REPO}); use a folder outside"
        )
    names = [part.lower() for part in target.parts]
    for entry in never_load_names():
        wanted = entry.split("/")
        for i in range(len(names) - len(wanted) + 1):
            if names[i : i + len(wanted)] == wanted:
                raise ArchiveError(
                    f"refused: the path of --out has the never-load folder name '{entry}', so "
                    "every file in it would be refused"
                )
    if dry_run:
        return
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise ArchiveError(f"refused: {out} exists and is not empty")
    if plan is not None:
        probe = target
        while not probe.exists():
            probe = probe.parent
        need = int(plan_bytes(plan) * 1.1)
        free = shutil.disk_usage(probe).free
        if free < need:
            raise ArchiveError(
                f"refused: the plan needs about {need / 1e9:.1f} GB (with 10 percent more) "
                f"and {probe} has {free / 1e9:.1f} GB free"
            )


def check_companies(companies: int | None) -> None:
    if companies is not None and not 1 <= companies <= 3:
        raise ArchiveError("refused: --companies is 1 to 3")


def make(out: Path, size: str, seed: int, companies: int | None, jobs: int) -> Manifest:
    if size not in SIZES:
        raise ArchiveError(f"refused: unknown size '{size}' (ci, scale or large)")
    check_companies(companies)
    plan = build_plan(SIZES[size], seed, companies)
    check_out(out, plan, dry_run=False)
    out.mkdir(parents=True, exist_ok=True)
    (out / "exam").mkdir(exist_ok=True)
    results = write_all(plan, out, jobs)
    manifest = assemble(plan, results)
    write_text_whole(
        out / "exam" / "manifest.schema.json",
        json.dumps(Manifest.model_json_schema(by_alias=True), indent=1),
    )
    write_text_whole(
        out / "exam" / "manifest.json", manifest.model_dump_json(by_alias=True, indent=1)
    )
    return manifest


def verify(out: Path, sample: int, seed: int) -> Report:
    """Check the files on disk against the key: size always, sha256 when the bytes are fixed."""
    import hashlib

    path = out / "exam" / "manifest.json"
    if not path.is_file():
        raise ArchiveError(f"refused: {path} does not exist")
    manifest = Manifest.model_validate_json(path.read_text(encoding="utf-8"))
    files = sorted(manifest.files, key=lambda e: e.path)
    chosen = random.Random(seed).sample(files, min(sample, len(files)))
    report = Report(checked=len(chosen))
    for entry in chosen:
        target = out / entry.path
        if not target.is_file():
            report.problems.append(f"missing: {entry.path}")
            continue
        if target.stat().st_size != entry.bytes:
            report.problems.append(f"size differs: {entry.path}")
            continue
        if entry.deterministic:
            digest = hashlib.sha256()
            with target.open("rb") as handle:
                while piece := handle.read(8 * 1024 * 1024):
                    digest.update(piece)
            if digest.hexdigest() != entry.sha256:
                report.problems.append(f"sha256 differs: {entry.path}")
    return report
