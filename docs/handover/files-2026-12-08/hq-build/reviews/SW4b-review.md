# SW4b review (PR 202, t/SW4b-mask-leftovers): privacy

Reviewer: a fresh reviewer, 7 Dec 2026. Read: the brief, the PR body, the diff of `finders.ts`, `scrub.ts`, `personal.py`, the samples and every changed test. Probes ran from `/tmp/sw4b-probe` (copies of `finders.ts` on main and on the branch, built with the worktree's esbuild; Python imported read-only from `/home/user/wt/SW4b/services/record/src`). Plates are left out on the lead's ruling and are not judged here.

## (1) The red timing test: not caused by this branch

`services/access/test/finders.test.ts`, DENSE unit `"@a.bc4"`, 100 KB, best of 3, limit 200 ms.

- Main against branch, the same 100 KB line, run in turn in one process, 15 to 20 runs each: main min 40.6 / 34.2 / 30.3 ms, branch min 41.2 / 33.4 / 33.4 ms; medians 43 to 80 ms for both, varying run to run. In the test's own order (2 KB warm-up, then best of 3 at 100 KB): main 43 to 55 ms, branch 42 to 57 ms. No warm-up effect: the first 100 KB run is 60 to 105 ms on both, the best of 3 about 45 ms.
- Variants of the branch, each within the noise: `ibanAt` without a regex (four char tests), `ibanAt` always false, the old HEAD (no `90 spaced` alternative), `domains` as an array instead of a Map. None moves the minimum by more than 3 ms.
- A profile of the unit (branch): `touching` 33 of 52 ms (three passes over the whole text, 33,000 touching spans), the garbage collector about 20%, the rest spread over `Points`, `onePass`, `emailSpans`. No hot line, nothing new from SW4b.

So nothing in this branch made the test slower that can be measured here; 212 ms on GitHub means a runner about 4 to 5 times slower than this machine, the same margin main has (PR 199 was hot on the same test). I found no one-line source change that halves this unit: its cost is the three full passes of the touching walk over 16,667 addresses, a design change outside this brief. The honest step is a re-run of the check. If it fails again, the lead decides whether the e-mail-dense units need a cheaper touching walk (a task of its own), not a raised limit.

## Findings

1. **should-fix**: `services/access/src/model/finders.ts` `oneCase` (about line 93) and `services/record/src/record_service/reader/personal.py` `_iban_ok` (about line 73). An IBAN whose letters after the check digits are in mixed case is refused: `"GB29 Nwbk 6016 1331 9268 19"` and `"Gb29 nWBK 6016 1331 9268 19"` give no span, in both languages (a capitalised word, as phones and Word autocorrect write it). Turkish IBANs carry no letters after the check digits, so the TR case is safe; foreign IBANs of suppliers are not. What should happen: any case, as the brief says ("mixed-case"). Smallest fix: drop the one-case rule; exact length for the country plus mod 97 already leaves about 1 in 97 of the rare tokens that have exactly that shape. Add `GB29 Nwbk…` as a positive in the samples.

2. **should-fix**: `PHONE_90_SPACED` (finders.ts about line 212, personal.py about line 179). Spaced forms with 90 still missed in both: `"(90) 528 123 45 67"`, `"90  528 123 45 67"` (two spaces after 90), `"90\n528 123 45 67"`. The first is a common written form. Smallest fix: allow `\(90\)` in place of `90`, and `WS_LINE+` (`[^\S\r\n]+`) after it, in the finder, in `HEAD` and in `PHONE_HEAD` of both files; a sample for each. The line break may stay out on purpose; say so in the comment.

3. **should-fix**: `personal.py` line 442. Python's `_STARTS` now holds every small letter, so its `can_start` (line 623) lets a value end before any small letter of prose; TypeScript instead lets a small letter start only at an IBAN's head (`ibanAt`). The spans agree (my 38 cases, all three forms, glued and at edges: parity true), but the two walks no longer read alike, which is what the parity rule is there to keep, and Python looks at more places in prose. Smallest fix: keep `_STARTS` in capitals and add `_iban_at(q)` (small letter and `_IBAN_HEAD.match`) where TypeScript calls `ibanAt`.

4. **should-fix (lead's call, no change needed to merge)**: the T.C. window rate. Measured over 20,000 runs each, "No <run> son": 12 digits 2.0%, 13 digits 2.6%, 14 digits 3.8% (about 1 in 26), 14-digit timestamps YYYYMMDDhhmmss of 2020 to 2027 2.8%. The builder's "1 in 30" is right in order. Masking is the safe side, the brief asked for every window, and the spans are marked `tc_kimlik`, so an order number becomes a T.C. placeholder for the model about 1 time in 26. One sound narrowing if the lead wants it: a 14-digit run that reads as a date and time (19xx or 20xx, month 01 to 12, day 01 to 31, hour under 24, minutes and seconds under 60) is not read by windows; a real T.C. number glued into such a shape is rare. I would merge without it.

## What I tried and found holding

- Lower and mixed-case head IBANs (`tr14 …`, `tR14 …`, `Tr14…`, `gb29 nwbk …`, `gb29NWBK…`, no-break spaces), glued to a phone, an e-mail, another IBAN, words (`IBANtr14…TL`), ending in letters (`mu17…mur` then a phone): all found in finders, the same spans in Python, and `scrub()` masks every glued pair I tried (`tr14…05281234567`, `ali@ornek.exampletr14…`, `gb29nwbk…tr14…`, `10000000146gb29nwbk…`).
- T.C. windows: 12, 13 and 14 digits with the number at each window, glued to letters on both sides, in Turkish text; 15 digits and `+` before stay alone as the brief says. Not new, noted only: two T.C. numbers joined by one digit (`10000000146710000000146`, 23 digits) leak in finders and scrub, as on main.
- Spaced 90 phone: spaces, dots, dashes, `(528)`, tabs, a line break between groups, glued to letters, to an e-mail on each side, two on two lines.
- Not tried: put-back at block edges in `mask.ts` with the new forms (no time left).

## (5) Changed existing tests

- `test_an_iban_needs_a_real_country_code_and_its_length` (test_personal.py): now counts only `iban` spans. Honest: its subject is the IBAN finder, and the T.C. windows it now hits are the intended cost of form 2, with their own negatives (`12345678901234` → nothing). It does lose the one place that counted every kind on 5,000 product codes; finding 4 covers that rate.
- `test_a_tc_kimlik_in_a_longer_run…`: `123{good}` turned positive (14 digits, now in range), `{good}567` replaced by `{good}5678` and `1234{good}` (15 digits). Honest: the negative moved to the new edge.
- "a long number is not cut…" (TS and Python): `10000000146000` (now a T.C. window) replaced by `710000000146033` (15 digits). Honest, the same idea one digit further.
- "finds a T.C. number in a run of 12 or 13…" (both): renamed and extended; no old assertion removed.
- Sample `Örnek kod 10000000146000 son.` turned from a negative twin into a positive; new negatives at 14 digits without a T.C. window and at 15 digits. Honest. `parity.ornek.json` regenerated: its removed lines are only that sample's variants.
- No limit raised; seven new DENSE units in both languages.

merge as it is
