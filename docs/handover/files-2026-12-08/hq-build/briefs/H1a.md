# H1a. The `card` finder in the record service, and one sample file both services read

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 16). Builder: Sonnet. Size S, record service only (Python). One pull request; then a fresh reviewer reads only this brief and the diff.

**Start when** contract PR 3 (`t/G6-contract-3`) is merged into `origin/main` (`git show origin/main:packages/contracts/src/values.ts | grep -n '"card"'` finds `card` in `PII_KINDS`). Runs beside every other H brief. H1b (masking) waits for this one: it reads the sample file you make.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H1a-card-finder /home/user/wt/H1a origin/main`, then `pnpm install --frozen-lockfile` and `uv sync --project services/record` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `docs/contracts/data.md` ("Personal data"), `docs/contracts/intake.md` ("Personal data (F3)") and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## What the contract says

`PII_KINDS` gains `card`: "a payment card number: 13 to 19 digits, whole or in groups split by one space or dash, that passes the Luhn check". The record service marks it in `passage.pii` like the other five kinds. The access service will run the same finders before a model call (H1b), so the two must agree on one shared sample file.

## Steps

1. **The finder** (`services/record/src/record_service/reader/personal.py`):
   - `Kind` gains `"card"`. The module's docstring names it.
   - `_CARD`: 13 to 19 digits, either compact, or in groups of 1 to 6 digits split by exactly one separator, the same one throughout (a space `[^\S\r\n]` or a dash `-`), never a line break, never two separators in a row. Not preceded by a letter, a digit, `_`, `+` or `-`, and not followed by a letter, a digit or `_` (use the same look-around style as `_TC`). Linear time: bounded repeats only, no nested quantifiers.
   - `_card_ok(digits)`: the digit count is 13 to 19 and the Luhn check passes. Nothing more: no list of card brands, issuers or prefixes (the module holds no lists of real issuers). Do not add rules the contract does not state.
   - `_card_spans(body)`.
   - `_FINDERS` gains `_card_spans` **last**, so every existing span stays as it is (when two finders mark one place, the earlier kind wins). Change the `find` docstring's order line to name `card` last.
2. **The shared sample file** `eval/pii/samples.ornek.json` (new; `eval/` holds the fixed test sets): a JSON list of `{ "note": "...", "text": "...", "spans": [{ "kind", "start", "end" }] }`. Offsets are **code points** (Python string indexes, as `passage.pii` stores them), start included, end not. At least 30 samples:
   - each of the six kinds in each written form the finders take (compact and grouped IBAN, a T.C. number whole and in 3-3-3-2 groups, each phone form, an e-mail, each plate shape, a card compact, in 4-4-4-4 groups with spaces, with dashes, and a 15-digit 4-6-5 one);
   - refusals: a card number that fails Luhn, a 12-digit and a 20-digit run, mixed separators ("4111 1111-1111 1111"), a line break inside, a digit run glued to letters;
   - two kinds in one text, and one where two finders could mark the same place (the earlier kind wins);
   - one text with an emoji or another character outside the Basic Multilingual Plane **before** an identifier, so a reader that counts UTF-16 units instead of code points gets the offsets wrong.
   - Every value is made from reserved or test space, as `services/record/tests/test_personal.py` does (bank code 00000, area codes 528 and 299, `.example` domains, Q/W/X plates, T.C. bases from 100000001) and, for cards, the well-known test numbers or numbers you make up that pass Luhn. No real person, company, number or address. Names in a `note` start with "Örnek".
3. **Tests** (`services/record/tests/test_personal.py`, add; and `services/record/tests/test_pii_samples.py`, new):
   - `KINDS` in the existing test gains `card`.
   - Card: found compact, in groups of four with spaces, with dashes, 13 and 19 digits; refused when Luhn fails, at 12 and 20 digits, with mixed separators, across a line break, glued to a letter; the existing kinds are not changed by the new finder (every existing assertion passes as it is).
   - `test_pii_samples.py`: for every sample of `eval/pii/samples.ornek.json`, `find(text)` equals its spans exactly (kind, start, end), and the file parses with the shape above. Read the file by a path from the test's own place (`Path(__file__).resolve().parents[3] / "eval" / "pii" / "samples.ornek.json"` or what the repository's layout needs), never from the working folder.
   - The speed test the module already has, if any, also runs over a long text of digits and separators (linear time). No fixed sleeps; a bound on wall time only if the existing tests already use one, with the same margin.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, or anything under `services/access` or `apps/`. Passages already cut are not marked again here (see "Not in this task").
- Change the other five finders, `MAX_SPANS`, `as_json` or `mask`.
- Build SQL from text (this task needs no SQL).

## Not in this task (the lead knows)

- Passages already in the database are not scanned again for cards. The model door (H1b) runs the finders itself at every send, so masking still covers them; their level stays as it was.

## Checks

- `cd services/record && uv run pytest tests/test_personal.py tests/test_pii_samples.py`, then `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy`, each pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, what you did not do, and anything this brief did not expect.
