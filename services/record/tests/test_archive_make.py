"""Same seed, same bytes; another seed, other bytes; the key's own rules; the plans; refusals."""

import hashlib
import json
import shutil
import tracemalloc
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from archive_helpers import member_bytes
from ornek_archive import ArchiveError, check_out, make, verify
from ornek_archive.__main__ import main
from ornek_archive.expect import REPO, never_load_names
from ornek_archive.manifest import Manifest
from ornek_archive.model import Doc, FileSpec
from ornek_archive.plan import build_plan
from ornek_archive.sizes import CI, LARGE, SCALE
from ornek_archive.writers.pdf import scan_bytes, write_scan_pdf
from pypdf import PdfReader

ALL_KINDS = {
    "pdf_text", "pdf_scan", "pdf_mixed", "pdf_password", "pdf_damaged", "docx", "xlsx", "pptx",
    "rtf", "csv", "txt", "eml", "md", "html", "html_fragment", "png", "zip", "empty", "hidden",
}  # fmt: skip


def _decrypted_text(path: Path, password: str) -> str:
    reader = PdfReader(path)
    assert reader.decrypt(password)
    return "\n".join(page.extract_text() for page in reader.pages)


def _same_but_for_encrypted(a: Manifest, b: Manifest) -> None:
    def neutral(m: Manifest) -> dict[str, Any]:
        data = m.model_dump(by_alias=True)
        data["totals"]["bytes"] = 0
        for f in data["files"]:
            if not f["deterministic"]:
                f["bytes"], f["sha256"] = 0, ""
        return data

    assert neutral(a) == neutral(b)


def test_same_seed_same_bytes(ornek_ci_archive: Any, tmp_path: Path) -> None:
    out, first = ornek_ci_archive
    other = tmp_path / "again"
    second = make(other, "ci", 1, None, 1)
    _same_but_for_encrypted(first, second)
    for entry in first.files:
        if entry.deterministic:
            assert (out / entry.path).read_bytes() == (other / entry.path).read_bytes(), entry.path
        else:
            assert entry.password
            assert _decrypted_text(out / entry.path, entry.password) == _decrypted_text(
                other / entry.path, entry.password
            )


def test_parallel_jobs_change_no_byte(ornek_ci_archive: Any, tmp_path: Path) -> None:
    out, first = ornek_ci_archive
    second = make(tmp_path / "jobs", "ci", 1, None, 3)
    _same_but_for_encrypted(first, second)


def test_two_companies_in_parallel_change_no_byte(tmp_path: Path) -> None:
    parallel = make(tmp_path / "par", "ci", 1, 2, 4)
    serial = make(tmp_path / "ser", "ci", 1, 2, 1)
    assert len(parallel.companies) == 2
    _same_but_for_encrypted(parallel, serial)
    zips = 0
    for root, manifest in ((tmp_path / "par", parallel), (tmp_path / "ser", serial)):
        for entry in manifest.files:
            for member in entry.members:
                if member.kind == "zip":
                    continue
                zips += 1
                data = member_bytes(root / entry.path, member.path)
                assert hashlib.sha256(data).hexdigest() == member.sha256, (entry.path, member.path)
    assert zips


def test_zip_members_never_share_a_temporary_file(tmp_path: Path) -> None:
    """Two companies each have an inner ZIP of the same name: their temporary files must differ."""
    from datetime import datetime

    from ornek_archive.model import FileResult, FileSpec
    from ornek_archive.writers.sink import Sink
    from ornek_archive.writers.zips import write_zip

    when = datetime(2025, 1, 1, 9, 0)
    member = FileSpec("same.txt", "txt", "c1", when, "m1")
    outer = FileSpec("İç Arşiv 0001.zip", "zip", "c1", when, "z1", members=(member,))
    seen: list[Path] = []

    def make_member(spec: FileSpec, temp: Path) -> FileResult:
        seen.append(temp)
        temp.write_bytes(b"x")
        return FileResult(spec.path, 1, "", 1, True, [])

    tmp = tmp_path / "tmp"
    tmp.mkdir()
    for n in range(2):
        with Sink(tmp_path / f"out{n}.zip") as sink:
            write_zip(sink, outer, tmp, make_member)
    assert len(set(seen)) == 2


def test_nothing_is_left_half_written(ornek_ci_archive: Any, tmp_path: Path) -> None:
    from datetime import datetime

    from ornek_archive.writers.sink import copy_whole

    out, manifest = ornek_ci_archive
    assert not list(out.rglob("*.part"))
    assert not (out / ".tmp").exists()
    json.loads((out / "exam" / "manifest.json").read_text(encoding="utf-8"))
    source = tmp_path / "a.txt"
    source.write_text("x", encoding="utf-8")
    with pytest.raises(OSError):  # the target's folder is a file: the copy fails, no part stays
        copy_whole(source, source / "b.txt", datetime(2025, 1, 1))
    assert not list(tmp_path.rglob("*.part"))
    for dup in manifest.duplicates:
        assert (out / dup.file).read_bytes() == (out / dup.same_as).read_bytes()


def test_another_seed_other_bytes_same_counts(ornek_ci_archive: Any, tmp_path: Path) -> None:
    out, first = ornek_ci_archive
    other = make(tmp_path / "two", "ci", 2, None, 1)
    assert other.totals.by_kind == first.totals.by_kind
    assert other.totals.plants == first.totals.plants
    assert other.totals.files == first.totals.files
    mine = {e.path: e.sha256 for e in first.files if e.deterministic}
    theirs = {e.path: e.sha256 for e in other.files if e.deterministic}
    assert mine.keys() == theirs.keys()
    differing = sum(1 for p in mine if mine[p] != theirs[p])
    assert differing > len(mine) // 2
    assert {f.value for f in first.facts} != {f.value for f in other.facts}


def test_manifest_is_valid_and_has_its_schema(ornek_ci_archive: Any) -> None:
    out, manifest = ornek_ci_archive
    text = (out / "exam" / "manifest.json").read_text(encoding="utf-8")
    assert Manifest.model_validate_json(text) == manifest
    assert json.loads(text)["schema"] == "ornek-archive/1"
    schema = json.loads((out / "exam" / "manifest.schema.json").read_text(encoding="utf-8"))
    assert schema["title"] == "Manifest"
    assert verify(out, 1000, 1).problems == []


def _company_codes() -> set[str]:
    data = yaml.safe_load((REPO / "config" / "sections.yaml").read_text(encoding="utf-8"))
    return {str(row["code"]) for row in data["company"]}


def _days(a: str | None, b: str | None) -> tuple[date | None, date | None]:
    return (date.fromisoformat(a) if a else None, date.fromisoformat(b) if b else None)


def _check_corroborations(
    corroborations: list[tuple[str, list[str]]],
    kind_of: dict[str, str],
    copies: set[str],
) -> None:
    """2 to 4 files of different kinds, never a copy and never a newer version of one."""
    assert corroborations
    for fact, files in corroborations:
        assert 2 <= len(files) <= 4, (fact, files)
        assert len(set(files)) == len(files), (fact, files)
        kinds = [kind_of[f] for f in files]
        assert len(set(kinds)) == len(kinds), (fact, files, kinds)
        assert not set(files) & copies, (fact, files)


def _copies(duplicates: list[tuple[str, str]], near: list[tuple[str, str]]) -> set[str]:
    return {x for pair in duplicates + near for x in pair}


@pytest.mark.parametrize(("size", "companies"), [(CI, None), (CI, 2), (SCALE, None)])
def test_corroborations_are_independent(size: Any, companies: int | None) -> None:
    plan = build_plan(size, 1, companies)
    kind_of = {s.path: s.kind for s in plan.specs}
    copies = _copies(
        list(plan.world.duplicates), [(f, o) for f, o, _ in plan.world.near_duplicates]
    )
    _check_corroborations(plan.world.corroborations, kind_of, copies)


def test_the_key_lists_independent_corroborations(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    kind_of = {e.path: e.kind for e in manifest.files}
    copies = _copies(
        [(d.file, d.same_as) for d in manifest.duplicates],
        [(n.file, n.older) for n in manifest.near_duplicates],
    )
    _check_corroborations([(c.fact, c.files) for c in manifest.corroborations], kind_of, copies)


def test_the_ten_page_pdf_has_facts_on_many_known_pages(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    (path,) = manifest.sets.ten_page_pdf
    entry = next(e for e in manifest.files if e.path == path)
    assert entry.pages == 10
    pages = {src.where["page"] for f in manifest.facts for src in f.sources if src.file == path}
    assert len(pages) >= 5, pages


def test_ci_has_an_outside_address_and_an_international_domain(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    mails = [p.value for p in manifest.pii if p.type == "email" and not p.decoy]
    assert any(m.endswith("@example.com") for m in mails)
    assert any(not m.rsplit("@", 1)[1].isascii() for m in mails)


def test_plants_are_consistent(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    facts = {f.id: f for f in manifest.facts}
    codes = _company_codes()
    assert {f.area for f in facts.values()} <= codes
    assert {"P", "Y"} <= {f.area for f in facts.values()}
    for clash in manifest.clashes:
        a, b = facts[clash.a], facts[clash.b]
        assert (a.thing, a.attribute) == (b.thing, b.attribute)
        assert a.value != b.value
        start = max(date.fromisoformat(a.valid_from), date.fromisoformat(b.valid_from))
        ends = [d for d in (_days(a.valid_to, b.valid_to)) if d]
        assert not ends or start <= min(ends)
        assert clash.overlap.from_ == start.isoformat()
    for update in manifest.updates:
        old, new = facts[update.old], facts[update.new]
        assert (old.thing, old.attribute) == (new.thing, new.attribute)
        assert date.fromisoformat(new.valid_from) > date.fromisoformat(old.valid_from)
        assert date.fromisoformat(update.closes_on) == date.fromisoformat(
            new.valid_from
        ) - timedelta(days=1)
    for c in manifest.corroborations:
        assert len(set(c.files)) >= 2
    plants = manifest.totals.plants
    assert plants.corroborations >= 3 and plants.updates >= 3 and plants.clashes >= 2
    assert plants.risky_P >= 5 and plants.risky_Y >= 5
    assert plants.duplicates >= 1 and plants.near_duplicates >= 2 and plants.never_load >= 2
    assert plants.hostile >= 2 and plants.pii > 0 and plants.decoys > 0
    assert any(len(g.clashes) >= 5 for g in manifest.clash_groups)
    assert all(c.name.startswith("Örnek") for c in manifest.companies)
    assert all(t.name.startswith("Örnek") for t in manifest.things)
    assert all(e.name_form == "NFD" for e in manifest.files if e.path != _nfc(e.path)) and any(
        e.name_form == "NFD" for e in manifest.files
    )
    assert {n.kind for n in manifest.not_covered} == {
        "docx_password",
        "xlsx_password",
        "zip_password",
    }


def _nfc(path: str) -> str:
    import unicodedata

    return unicodedata.normalize("NFC", path)


def test_never_load_names_are_in_the_listed_files_only(ornek_ci_archive: Any) -> None:
    _, manifest = ornek_ci_archive
    names = never_load_names()
    listed = {n.file for n in manifest.never_load}

    def has_name(path: str) -> bool:
        parts = [p.lower() for p in Path(path).parts]
        for name in names:
            want = name.split("/")
            if any(parts[i : i + len(want)] == want for i in range(len(parts))):
                return True
        return False

    assert listed
    for entry in manifest.files:
        assert has_name(entry.path) == (entry.path in listed), entry.path
        if entry.path in listed:
            assert entry.expect.now.intake == "never_load"


def test_ci_plan_has_every_kind_and_the_plants() -> None:
    plan = build_plan(CI, 1)
    assert {s.kind for s in plan.specs} == ALL_KINDS
    assert 40 <= len(plan.specs) <= 60
    assert sum(s.est_bytes for s in plan.specs) <= 6_000_000
    assert max(s.est_pages for s in plan.specs if s.kind == "pdf_text") >= 60
    assert 10 in {s.pages_hint for s in plan.specs}


def test_large_and_scale_plans() -> None:
    big = build_plan(LARGE, 1)
    assert len(big.specs) >= 3000
    assert sum(s.est_bytes for s in big.specs) >= 3_000_000_000
    assert any(900 * 2**20 <= s.est_bytes <= 2**30 for s in big.specs)
    assert max(s.est_pages for s in big.specs if s.kind == "pdf_text") >= 300
    assert len(big.world.facts) >= 15_000
    assert max(len(c) for c in big.world.clash_groups.values()) >= 300
    assert sum(1 for f in big.world.facts.values() if f.area == "P") >= 1000
    assert sum(1 for f in big.world.facts.values() if f.area == "Y") >= 1000
    assert len(big.world.corroborations) >= 500 and len(big.world.updates) >= 500
    assert len(big.world.clashes) >= 100 and len(big.world.never_load) >= 20
    assert len(big.world.duplicates) >= 50
    small = build_plan(SCALE, 1)
    assert 1100 <= len(small.specs) <= 1300
    assert all(s.est_bytes < 40 * 2**20 for s in small.specs)
    assert len(small.world.facts) >= 3000


def test_scan_writer_keeps_memory_small() -> None:
    class Null:
        size = 0

        def write(self, data: bytes, /) -> int:
            self.size += len(data)
            return len(data)

        def tell(self) -> int:
            return self.size

        def flush(self) -> None:
            return None

    from datetime import datetime

    from ornek_archive.model import ScanSpec
    from ornek_archive.seeds import rng

    spec = FileSpec(
        path="x.pdf", kind="pdf_scan", company="c1", file_date=datetime(2025, 1, 1),
        file_id="x", doc=Doc("t", "a"), scan=ScanSpec(23, 300),
    )  # fmt: skip
    sink = Null()
    tracemalloc.start()
    write_scan_pdf(sink, spec, rng(1, "c1", "x"))
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert sink.size >= scan_bytes(300, 23) > 200_000_000
    assert peak < 32 * 2**20


def test_refusals_write_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: Any
) -> None:
    inside = REPO / "services" / "record" / "never-made"
    with pytest.raises(ArchiveError, match="inside the repository"):
        make(inside, "ci", 1, None, 1)
    assert not inside.exists()
    named = tmp_path / "exam" / "out"
    with pytest.raises(ArchiveError, match="never-load"):
        make(named, "ci", 1, None, 1)
    assert not named.exists()
    full = tmp_path / "full"
    full.mkdir()
    (full / "a.txt").write_text("x")
    with pytest.raises(ArchiveError, match="not empty"):
        make(full, "ci", 1, None, 1)
    assert [p.name for p in full.iterdir()] == ["a.txt"]
    monkeypatch.setattr(shutil, "disk_usage", lambda _p: shutil._ntuple_diskusage(10, 9, 1_000_000))
    target = tmp_path / "tight"
    with pytest.raises(ArchiveError, match="GB"):
        make(target, "ci", 1, None, 1)
    assert not target.exists()
    with pytest.raises(ArchiveError):
        check_out(tmp_path / "ok" / "exam", None, dry_run=True)
    # on the command line: one plain line, exit 1
    assert main(["make", "--size", "ci", "--out", str(named)]) == 1
    err = capsys.readouterr().err
    assert err.count("\n") == 1 and err.startswith("refused")


def test_dry_run_writes_nothing(tmp_path: Path, capsys: Any) -> None:
    target = tmp_path / "plan"
    assert main(["make", "--size", "large", "--dry-run", "--out", str(target)]) == 0
    printed = capsys.readouterr().out
    assert "large" in printed and "long_pdf" in printed
    assert not target.exists()


@pytest.mark.parametrize(
    "argv",
    [
        ["make", "--size", "huge", "--out", "X"],
        ["make", "--size", "ci"],
        ["make", "--size", "ci", "--companies", "0", "--out", "X"],
        ["make", "--size", "ci", "--companies", "5", "--out", "X", "--dry-run"],
        ["make", "--size", "ci", "--companies", "0", "--out", "X", "--dry-run"],
        ["make", "--size", "ci", "--jobs", "0", "--out", "X"],
        ["frobnicate"],
        ["make", "--size", "ci", "--seed", "abc", "--out", "X"],
    ],
)
def test_every_refusal_is_one_line_and_exit_1(argv: list[str], tmp_path: Path, capsys: Any) -> None:
    target = tmp_path / "never"
    assert main([a if a != "X" else str(target) for a in argv]) == 1
    err = capsys.readouterr().err
    assert err.count("\n") == 1 and err.startswith("refused"), err
    assert not target.exists()
