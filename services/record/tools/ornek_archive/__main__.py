"""The command line: `make` and `verify`. A refusal is one plain line and exit 1."""

import argparse
import os
import sys
import time
from collections import Counter
from pathlib import Path
from typing import NoReturn

from . import ArchiveError, check_companies, check_out, make, plan_bytes, verify
from .plan import build_plan
from .sizes import SIZES


class _OneLine(argparse.ArgumentParser):
    """A wrong argument is one plain line and exit 1, not a usage block and exit 2."""

    def error(self, message: str) -> NoReturn:
        raise ArchiveError(f"refused: {message}")


def _dry_run(size: str, seed: int, companies: int | None, out: Path) -> None:
    check_companies(companies)
    plan = build_plan(SIZES[size], seed, companies)
    check_out(out, plan, dry_run=True)
    kinds = Counter(s.kind for s in plan.specs)
    print(f"size {size}, seed {seed}: {len(plan.companies)} companies, {len(plan.specs)} files")
    for kind, count in sorted(kinds.items()):
        subtotal = sum(s.est_bytes for s in plan.specs if s.kind == kind)
        pages = sum(s.est_pages for s in plan.specs if s.kind == kind)
        print(f"  {kind:14s} {count:6d} files  about {subtotal / 1e6:10.1f} MB  {pages:8d} pages")
    big = max(plan.specs, key=lambda s: s.est_bytes)
    print(
        f"estimated bytes: {plan_bytes(plan) / 1e9:.2f} GB; the largest file is {big.est_bytes / 2**20:.0f} MiB ({big.path})"
    )
    print(f"facts {len(plan.world.facts)}, personal values {len(plan.world.pii)}")
    print(
        f"corroborations {len(plan.world.corroborations)}, updates {len(plan.world.updates)}, clashes {len(plan.world.clashes)}"
    )
    print(
        f"clash groups {', '.join(f'{g}: {len(c)} lines' for g, c in plan.world.clash_groups.items())}"
    )
    longest = max((s for s in plan.specs if s.kind == "pdf_text"), key=lambda s: s.est_pages)
    print(f"longest text PDF: {longest.est_pages} pages")
    print(
        "named subsets: ten_page_pdf, ordinary_50 (chosen when files are written), one_gb, long_pdf"
    )
    for key in ("ten_page_pdf", "one_gb", "long_pdf"):
        print(f"  {key}: {len(plan.sets[key])} file(s)")


def main(argv: list[str] | None = None) -> int:
    parser = _OneLine(prog="ornek_archive")
    sub = parser.add_subparsers(dest="command", required=True, parser_class=_OneLine)
    made = sub.add_parser("make", help="write an archive and its key")
    made.add_argument("--size", choices=sorted(SIZES), required=True)
    made.add_argument("--seed", type=int, default=1)
    made.add_argument("--companies", type=int, default=None)
    made.add_argument("--jobs", type=int, default=None)
    made.add_argument("--out", type=Path, required=True)
    made.add_argument("--dry-run", action="store_true")
    check = sub.add_parser("verify", help="check files on disk against the key")
    check.add_argument("--out", type=Path, required=True)
    check.add_argument("--sample", type=int, default=100)
    check.add_argument("--seed", type=int, default=1)
    try:
        args = parser.parse_args(argv)
        if args.command == "make":
            if args.jobs is not None and args.jobs < 1:
                raise ArchiveError("refused: --jobs is 1 or more")
            if args.dry_run:
                _dry_run(args.size, args.seed, args.companies, args.out)
                return 0
            jobs = args.jobs or (1 if args.size == "ci" else min(4, os.cpu_count() or 1))
            started = time.monotonic()
            manifest = make(args.out, args.size, args.seed, args.companies, jobs)
            took = time.monotonic() - started
            t = manifest.totals
            print(
                f"wrote {t.files} files, {t.bytes / 1e6:.1f} MB, {t.pages} pages, "
                f"{len(manifest.facts)} facts, in {took:.1f} s with {jobs} job(s)"
            )
            print(f"by kind: {dict(t.by_kind)}")
            return 0
        report = verify(args.out, args.sample, args.seed)
        for problem in report.problems:
            print(problem)
        print(f"checked {report.checked} files, {len(report.problems)} problem(s)")
        return 1 if report.problems else 0
    except ArchiveError as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
