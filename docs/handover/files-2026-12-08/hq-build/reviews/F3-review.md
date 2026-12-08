# F3 review: personal data finders (branch t/F3-personal-data, 790ffb2)

Reviewer: fresh reviewer, 6 Dec 2026. Read the brief, CLAUDE.md, `docs/contracts/data.md` and `intake.md` (personal data), `0022`, `piiSpan` in `packages/contracts`, and the whole diff. No code changed.

## What I ran

- `uv run --locked pytest -q tests/test_personal.py tests/test_archive_personal.py tests/test_archive_reader.py -s`: **45 passed in 3.18 s**. Recall on `ci`: tc_kimlik 20/20, iban 8/8, phone 22/22, email 22/22, plate 8/8. 2 MB speed test 0.30 s.
- `pnpm with-db bash -c "cd services/record && uv run pytest -q tests_db/test_db_parse.py"`: **26 passed in 11.81 s**.
- `ruff check`, `ruff format --check`, `mypy`: all clean.
- A probe script of my own (kept in /tmp, not committed) for the cases below. Hostile inputs (1 MB of `@`, `a@` runs, 60-char locals, `0 ` runs, `34 A` runs, long dotted domains) each ran in 0.06 to 0.15 s: no backtracking problem.

## What is right

- Check digits: T.C. digit 10 and 11 match the published formula, first digit 1-9 enforced by the regex. IBAN mod 97-10 is correct (`int(c, 36)` maps 0-9 and A=10..Z=35), length 15-34, TR exactly 26.
- Phone: trunk `0` / `+90` / `0090`, area 2-5, 3-2-2 or 7, brackets with or without the 0; no digit before or after; no-trunk refused.
- Overlaps: earlier kind wins via a byte mask; output sorted, never overlapping, capped at 500.
- `mask` keeps length and everything outside spans (code point for code point).
- `db.py`: one extra array parameter `$7::text[]` cast to jsonb, one statement per chunk, inside the existing `_work(brain)` transaction (SET LOCAL ROLE + `set_config(..., true)`), parameters only. Passages are only written when `state == "parsed"`, and spans are only computed then: consistent. Handover and log carry a count only; the DB test checks no value lands in handover, steps or `record.meta`.
- No real bank codes, operator prefixes, provinces or domains. Test values are built in the tests from reserved space. P0 imported only in tests.

## Findings

1. **Should fix: an IBAN right after a shape-like token, or a second IBAN after a full-group one, is missed.** `personal.py:46-66`. `finditer` consumes the whole greedy match; when no trailing cut passes the check, the scan resumes after the match end, so an IBAN that starts inside the failed match is never tried. Shown: `"Ref AB12 " + grouped(TR IBAN)` finds nothing; `grouped(ES IBAN) + " " + grouped(PL IBAN)` finds only the ES one (24 characters end on a full group, so the PL groups join the first match). It is a recall hole on real text (IBAN lists, a code like `KT01` before an IBAN). Fix: loop with `_IBAN.search(body, pos)`; on success set `pos` to the span end, on failure set `pos = m.start() + 1`. Add both cases as tests.

2. **Should fix: any two letters count as a country, so about 1 in 97 code-shaped numbers is marked as an IBAN.** `personal.py:33-43`. Probe: 5000 invoice-like numbers `AB<digit>2026<9 digits>` (the shape of e-invoice numbers with a two-letter, one-digit prefix) gave 50 `iban` spans. The brief only asked for TR's length, but the review asked for country lengths: a table of the IBAN registry's country codes and lengths (a format list from SWIFT, not banks) cuts this to near zero for non-country prefixes and fixes lengths for real ones. Over-marking does not leak (it only lifts a passage to level 3 and hides it from share links), but it inflates the batch's `pii` count and hides ordinary passages. If the lead keeps the brief's rule, record it as known.

3. **Should fix: the plate stop list misses common invoice and spec words.** `personal.py:147`. Marked as plates: `20 KDV 200` (from "%20 KDV 200,00 TL"), `12 AY 1200`, `16 GB 512`, `50 TRY 500`, `40 FT 2023`. KDV and TRY sit on nearly every Turkish invoice. Fix: add at least `KDV`, `TRY`, `YTL`, `AY`, `GB`, `MB`, `TB`, `KW`, `KWH`, `HP`, `FT`, `ML`, `MT`, `TON`, `PCS`, `SET`, `ADET` is 4 letters so not needed; keep the comment that these are units and words, not plates. Add tests.

4. **Should fix: separators match newlines, which joins two lines into one value.** `personal.py:72, 95-96, 142`. `\s` takes `\n` (and tab). Probes: `"Sayfa 12\nAB 123"` gives a plate `12\nAB 123`; `"Adet: 0\n528 123 45 67"` gives a phone `0\n528 123 45 67`; `"100\t000\t001\t46"` gives a T.C. Our table readers join cells with ` | `, so tabs are rare in passages, but a line ending in a number followed by a line starting with letters and digits is common (numbered lists, page numbers, quantities). The brief says single spaces (IBAN, T.C., plate) and spaces, dashes or dots (phone). Fix: use a horizontal-space class (`[^\S\r\n]`, which keeps NBSP) for the plate's province gap and the phone's trunk gap at least; a wrapped value in a PDF line stays a false negative, which the brief already accepts for values split across passages. If the builder keeps `\s` for IBAN groups (wrapped IBANs in PDFs), say so in the module docstring.

5. **Note: 1 in 100 eleven-digit numbers that start 1-9 pass the T.C. check.** `personal.py:71-87`. Probe: 53 of 5000 random 11-digit order numbers marked `tc_kimlik`. This is the limit of a check-digit finder (the brief says so via KVKK). Same for 11-digit numbers starting `02`-`05` as phones (no check at all). Worth one line in the lead's notes; a later job could require a nearby word ("T.C.", "kimlik", "TCKN") for bare 11-digit runs.

6. **Note: lookbehinds are ASCII-only for T.C. and IBAN.** `personal.py:33, 72`. `"ş10000000146"` and `"Ö" + IBAN` are marked. The brief says "no letter right before"; Turkish letters glued to a number are rare, and over-marking does not leak. Fix if cheap: `(?<![^\W_])` plus `+` for T.C., `(?<![^\W_])` for IBAN.

7. **Note: a T.C.-shaped local part wins over the e-mail.** `"10000000146@ornek.example"` gives one `tc_kimlik` span of the local part and no `email` span. The passage is still level 3 and the visible part is the domain; acceptable, but a masked screen would show `•••••••••••@ornek.example`. If wanted, run `email` before `tc_kimlik` (an e-mail span contains the digits anyway).

8. **Note (contract): offsets are Unicode code points; the contract does not say so.** `personal.py:6-7`, `data.md:309`, `tables.ts piiSpan`. Python and Postgres (`substr`, `length` on text) agree; JavaScript strings count UTF-16 units. Probe: `"😀 ali@ornek.example"` gives start 2; a TS `slice` would need 3. Nothing consumes the offsets in TS yet (no TS mask, by the brief), so no bug today. The first TS consumer (S4, B6 or B8) must convert, e.g. iterate `Array.from(body)`. Ask the coordinator to add "offsets count code points, as Postgres characters" to `data.md` and the `piiSpan` comment, and add the line to whichever brief builds the TS mask.

9. **Note: dead code.** `personal.py:132` `rstrip(".,")` can never strip: the TLD class is letters only and the match cannot end on `.` or `,`. `personal.py:103-111`: the digit-count check repeats what the regex already guarantees. Harmless; keep or remove.

10. **Note: style.** `tests_db/test_db_parse.py` `_staff_line` opens with a blank line inside the function. Ruff format accepts it.

## Verdict

Sound and close to the brief: check digits are right, writing is parameterised inside the sealed transaction, no value leaks into steps or handovers, tests and checks pass, and the regexes are linear. Not ready to merge as is: fix 1 (a real recall hole), 3 and 4 (false positives on everyday invoice text), and decide 2 with the lead (country table, or record the 1% rate). 5 to 10 are notes; 8 goes to the coordinator as a contract line.
