# P0 review: the Örnek test archive generator (`t/P0-test-archive`)

Fresh reviewer, 6 Dec 2026. I read `agent-rules.md`, the repo's `CLAUDE.md`, the brief `briefs/P0.md` with the lead's ruling at its end (no new package), then `git diff origin/main...HEAD` in `/home/user/wt/P0` (2 commits, 9619d68 and 82600f0). I changed no code. The archives and the probe script I made under `/tmp` are deleted.

## Checks I ran

- `uv run --locked pytest -q tests/test_archive_make.py tests/test_archive_reader.py`: 16 passed in 6.0 s.
- `ruff check .`, `ruff format --check .`, `mypy` in `services/record`: all clean (103 source files).
- `pnpm archive:make --size ci --seed 1` into two folders, the second with `--jobs 3`. The sha256 diff shows only `Arşiv/Şifreli/Şifreli Belge 0001.pdf`. That is 44 files, 1.5 MB, 123 pages, 96 facts, made in 0.1 s.
- `pnpm archive:make --size scale --seed 1 --jobs 4`: 1,176 files, 274.9 MB, 4,706 facts. The wall time was 2.1 s, and the largest process peaked at 121 MB resident. `/usr/bin/time` is not on this machine, so I measured with `resource.getrusage`. `archive:verify --sample 200` found 0 problems.
- I made `scale` again with `--jobs 1`. The manifests are equal once the password PDFs' hash and size are blanked. Only the 16 password PDFs differ on disk.
- `pnpm archive:make --size large --dry-run`: 3,832 files, about 3.70 GB, one file of 930 MiB, a 600-page text PDF, 18,750 facts, three clash groups of 300, 900 updates and 1,020 clashes. It wrote nothing. I did not run `large` for real.
- Probe (deleted): I wrote the two companies' `İç İçe Paket 0001.zip` side by side in 2 processes, 1,500 times. 91 inner members held the other company's text, and 227 writes failed with `FileNotFoundError` (finding 1).
- I spot-checked files by opening them. I read the XLSX members, sheet XML and `core.xml`, the ZIP member names and dates, the PDF header, fonts, ToUnicode map and xref, the `.eml`, the cp1254 CSV, the RTF, the NFD name on disk, and the staff CSV.
- `git status` was clean after the runs.

## What holds

- **Rule 6.** Every company, person, supplier, product, place and certificate name starts with "Örnek". The test checks this on `things` and `companies`. Document authors are "Örnek … Ofisi". The mail headers name "Örnek Gönderen Birimi". Plain cities and folder names only.
- **Personal data stays in the reserved spaces.**
  - T.C. numbers come from the 30-number pool (`10000000146` first) in plain and spaced forms.
  - IBANs use bank code `00000`, reserve digit `0` and a correct mod 97.
  - Mobiles are 0528 in three forms, and landlines 0 (299).
  - E-mail domains end in `.example`.
  - Plates use a real province code, a legal shape and one of Q/W/X.
  - Decoys fail their checks and carry `why`. The hostile file's URL is `ornek.example.com`.
  - The reader finds every planted value in its own file.
- **Determinism.** Each file has its own `random.Random` from sha256 of seed, company and file id. Nothing uses `hash()`, the clock or set order. ZIP and OOXML members have fixed dates and a fixed order. The password PDF is the only file marked `deterministic: false`, and the test compares its decrypted text. Byte equality holds between `--jobs 1` and `--jobs 4` on `scale` (but see finding 1).
- **Memory.** The sink hashes and counts while it writes and never reads a file back. A scanned page goes out in pieces of 64 rows, and only the object offsets are kept. XLSX rows go out in batches of 500 into the member. ZIP members pass through a temporary file with `copyfileobj`. The tracemalloc test writes 200 MB with a peak under 32 MB. Text kinds are built in memory, but they stay far under 1 MiB.
- **The key against the reader.** Every CI file and every ZIP member, inner ZIP included, is read with `read_file`. It gives the state and reason the key says. Each fact's sentence is in the reader's text, and on the right page for text PDFs. `KNOWN_GAPS` is empty.
- **Safety.**
  - `--out` is refused in these cases:
    - inside the repository (resolved, so symlinks are followed)
    - with a never-load name as whole folder names, case folded, read from `config/exam-folders.yaml`
    - when the folder exists and is not empty
    - when there is too little disk, said in GB
  - In each case nothing is written. Each refusal has a test.
  - The Dockerfile and `.dockerignore` copy only `services/record/src`.
  - `.gitignore` is untouched, and nothing lands in git.
- **pyproject.** Only `tools` was added to mypy `files`/`mypy_path` and to pytest `pythonpath`, plus an E501 ignore for `tools/**`. No package was added, `uv.lock` is untouched, and `no-build-package` is untouched. That keeps the lead's ruling. Password DOCX, XLSX and ZIP are listed in `not_covered` with reasons. The password PDF uses pypdf, which is already in the lock.
- **Sizes.**
  - `ci`: every kind, 44 files, 60-page and 10-page text PDFs, under 10 s.
  - `scale`: about 1,200 files, the largest 22.8 MB, at least 3,000 facts.
  - `large`, planned: every number in the brief's table.

## Findings

### Must fix

**1. ZIP temporary files collide across companies under `--jobs`.** `tools/ornek_archive/writers/zips.py:16`.

A member's temporary file is named `tmp / f"{hash_name(spec.path)}-{index}"`. For a ZIP inside a ZIP, the inner ZIP's `spec.path` is only its member name, `İç Arşiv 0001.zip`. Every company has one with that name. So in `scale` and `large`, two processes that write the inner ZIP of two companies at the same time share `.tmp/<n>-0(.part)`. One truncates or renames the other's file.

My probe wrote the pair side by side 1,500 times:
- 91 inner members held the other company's text, while the key described their own.
- 227 writes crashed with `FileNotFoundError`.

The manifest hashes what was written, so `verify` cannot see the error. Only the reader test would catch it, and it runs on `ci`, which has one company.

In today's plans the job order (largest first, then by path) keeps the two companies' ZIPs far apart. So a real run rarely hits this. It is still a silent wrong key, and it breaks performance rule 2 ("parallel and still the same") as soon as the order changes.

Fix: make the temporary name unique per write. Use `tempfile.mkstemp(dir=tmp)`, or derive it from the outer file's full path plus the member chain, for example pass `prefix=f"{hash_name(outer_path)}-{index}"` down. Then add the test in finding 6.

**2. The corroboration key lists copies and repeats kinds, so it cannot score B2b.** `tools/ornek_archive/build.py:193`, `tools/ornek_archive/plan.py:568-583` and `:643-660`.

`corroborations[].files` is rebuilt from every source of the fact, which counts these files:
- exact duplicates (`…_kopya.csv`, which Keep marks `seen` and never reads)
- near-duplicate versions (`Fiyat Listesi 2025 v2.xlsx`, `… (sürüm 2).docx`)
- the unchanged rows of the v2 price list, when the picked fact is a 2025 list price that was neither updated nor clashed

In `scale` this is what came out:
- 37 of 80 corroborations repeat a kind.
- 45 include a duplicate or near-duplicate.
- They span 2 to 8 files.

The brief says "one fact, same value, same period, in 2 to 4 files of different kinds". Example `f-000205`: `Parça 0007.htm`, `Fiyat Listesi 2025.xlsx`, its `v2`, its `_kopya`, `Muhasebe Aktarım 0003.csv` and its `_kopya5`, `Rapor 0008.pdf` and its `_kopya12`.

A B2b score that counts these as independent support would reward the engine for reading a file twice. The CI set does not show the problem, because its one duplicate is the price list and its 3 corroborations happen to stay clean. The test only checks `len(set(files)) >= 2`.

Fix:
- Build `files` from `b.placed` only. Do not let a corroborated fact's carrier be the source of a later exact or near duplicate, or list such copies in a separate field (`copies`).
- Leave price-list facts (`pl25` and `v2`) out of the corroboration pool.
- Assert in `test_plants_are_consistent` that each corroboration has 2 to 4 files, distinct kinds, and none listed in `duplicates` or `near_duplicates`. Run that assertion on a 2-company plan too.

### Should fix

**3. The 10-page PDF has every fact on page 1.** `tools/ornek_archive/writers/pdf.py:130-131`, used by `plan.py:459-469`.

Blocks are spread over pages only when `pages_wanted > len(blocks)`. The offer has 13 blocks for 10 pages, so all 12 facts land on page 1 and pages 2 to 10 are filler. This holds in `ci` and `scale` alike.

The brief wants `ten_page_pdf` "with facts on known pages", and F2's page ranges need facts on more than one page.

Fix: spread blocks whenever `pages_wanted > 1`, for example `slots = [i * pages_wanted // len(blocks) ...]` with no condition. Or give the offer fewer, larger blocks. Then assert in a test that the `ten_page_pdf` facts sit on at least 5 different pages.

**4. Exact duplicates and the manifest are not written whole-or-nothing.** `tools/ornek_archive/build.py:50-56` (`shutil.copyfile` straight to the real name) and `tools/ornek_archive/__init__.py:84-89` (`write_text` straight to `manifest.json`, then the schema after it).

Performance rule 3 says `.part` then rename, with the manifest written last. A killed run can leave a half duplicate, or a half `manifest.json` that `verify` then tries to parse.

Fix: copy through `Sink`, or to `<name>.part` then `os.replace`. Write the schema first, then `manifest.json.part`, then replace.

**5. Two of the brief's e-mail shapes are missing.** `tools/ornek_archive/text_tr.py:161-165`, `tools/ornek_archive/plan.py:240-263`.

- No outside party at `@example.com` appears anywhere.
- The one internationalised domain, `örnek-gıda.example`, belongs to company 2 only, so the CI set, the only one F3's tests run on, has no IDN address.

Fix:
- Give company 1 one IDN shared mailbox, for example a `muhasebe@` line in the `.eml` signature or on the slide.
- Add an outside contact `…@example.com` to the contract or an e-mail.
- Assert that both shapes appear in `ci`.

**6. The parallel test cannot see cross-company problems.** `tests/test_archive_make.py:61-64`.

`test_parallel_jobs_change_no_byte` uses `ci`, which has one company, so finding 1 passes it.

Fix: add a test that builds a 2-company plan at CI size, `make(out, "ci", 1, 2, 4)`, and compares it with `--jobs 1`. After finding 1 is fixed, also open every ZIP member and check that its bytes match the member's sha256 in the key.

**7. The command line does not always refuse in one line with exit 1.** `tools/ornek_archive/__main__.py:15-16, 44-58`.

- A bad `--size` or a missing `--out` goes to argparse, which prints a usage block and exits 2.
- `--dry-run` skips the `--companies` range check. With `companies or size.companies`, `--companies 0` silently means the default and `--companies 5` silently means 3.

Fix: catch argparse errors (`exit_on_error=False`, or override `error`) and print one line with exit 1. Check `--companies` in `_dry_run` as `make` does, and treat 0 as a refusal rather than "not given".

### Notes

**8. Copies carry facts and personal data.** Exact duplicates (`seen`) and near-duplicates appear as fact `sources` and as their own `pii` rows (cloned ids, `build.py:94-113`). That is a fair key, but F2, F3 and B9 scorers must drop rows whose file's `expect.<profile>.intake` is not `kept`. Say so in the `manifest.py` docstring or the README part.

**9. Update groups and fact validity.** The old fact of an update keeps `valid_to: null`, and the close date is only in `updates[].closes_on`. That matches the brief's shape. A scorer must read `updates`, not `facts`, for the expected close.

**10. `ordinary_50`.**
- In `ci` it holds 30 files, because the archive has only 44.
- In `scale` and `large` it mixes companies, which means two Brains.
- It includes `pdf_mixed` (scanned pages), hostile notes and near-duplicates.

P1 may want one company and plain kinds. Consider picking from the first company and leaving out `pdf_mixed`, hostile files and near-duplicates (`build.py`, `_ordinary`).

**11. The 500-file cap.** `expect.py:36` hard-codes `max_drop_files: 500` with no shared source. The per-file `expect.now` ignores the cap, yet a `scale` company has 588 files and a `large` company about 1,277. That is fine if P1 reads `limits`, but say which source the 500 comes from.

**12. OOXML created time.** `core.xml` writes the local +03:00 time with a `Z` suffix (`writers/ooxml.py:62`), so it is 3 hours off. Convert to UTC or write the offset. The PDF date writes `+03'00'` correctly.

**13. "Inside the repository" means this checkout only.** `REPO` comes from the file's own place (`expect.py:16`). Run from a worktree, an `--out` inside the main checkout, or another worktree, is not refused. A plain `git rev-parse --show-toplevel` of `--out`'s nearest existing parent would cover every checkout.

**14. The stray personal-data check skips plates.** `tests/test_archive_reader.py:151` only looks for shapes of 9 characters or more, so a plate like `01 UZW56` (8) is never checked against other files.

**15. pydantic.** The tool imports pydantic, which reaches the lock only through fastapi. The brief asked to name it in the dev group. Under the lead's ruling, leaving it out is reasonable, but a TypeScript consumer reads only the schema file anyway. State it in the report.

**16. Small code points.**
- `assemble` mutates `plan.world` (cloned personal-data ids, and it reads the private `_pii_n`), so it cannot be called twice on one plan (`build.py:94-113`).
- `plan_bytes` splits a sum into two halves that add back to the whole (`__init__.py:30-33`).
- `zips.py` imports `Callable` at the bottom with `noqa`.
- `ten_page_pdf` holds 3 files in `large`, one per company, where the brief says "one".

**17. Numbers inside product names.** Product names hold Turkish decimals ("Çimento 42,5 kg Torba", "Kablosu 3x2,5"). A value finder may pick them up. Either keep them as deliberate near-values and say so, or drop the digits.

## Not checked

- I did not run `pnpm check` in full. I ran only its record-service parts: ruff, format, mypy and the archive tests.
- I did not write `large` to disk, so I did not measure the MB/s of the giant-scan writer.
