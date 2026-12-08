# SW4 review 2: the fix commits (PR 199, t/SW4-mask-glued)

Second look, fix commits only: `fdf61a5..origin/t/SW4-mask-glued` (77e4ef3, 2aad1f3, eedabe3, 3096181, 2ae14bc).
Probes run from /tmp/sw4probe against the worktree /home/user/wt/SW4 at 2ae14bc, TS (tsx) and Python side by side.

## What I checked

**(1) The new `touchingOnes` / `_touching_ones` rule.** Sound. A neighbour is ignored only when it lies inside
another span of the same pass; both spans are blanked, so nothing between them gains a boundary. Any real
identifier X that is glued to a found span A and was not itself found has its first (or last) character outside
every span, so A still counts as touching and the next pass looks around it. Characters blanked by earlier passes
are `•`, not white space, so they still count as touching: more passes, never fewer. Overlapping losers are either
inside a kept span or joined to it, so they are covered too. Probes, all found whole, TS equal to Python:
`05281234567a@b.cd10000000146`, `10000000146a@b.cd,`, `a@b.cd05281234567x`,
`TR14…05281234567TR14…x` (IBAN, phone, IBAN), `x10000000146905281234567y` (T.C. and phone),
`a@b.cd10000000146a@b.cd`. The `subarray` views are gone (`holds`), limits unchanged.

**(2) The two new finders.** Both regexes are anchored by a negative look-behind on digit (and `+`) and a
negative look-ahead on digit, with fixed counts: at most a constant amount of backtracking per position, linear.
100 KB timings (TS / Python): `x110000000146` 67 / 83 ms, `9052812345678` 7 / 9 ms, `1234567890123 ` 46 / 43 ms,
`1111111111111a` 41 / 45 ms; all well under the 200 ms limit. Parity: every probe gave the same spans in both.
False hits: on 20,000 random 12 and 13 digit runs (Python, `random`), 1.6% get a T.C. span, as the first review
predicted (only over-masking); `9[02-5]…` 12-digit runs give a phone (0.4% of random runs, e.g.
`Tutar 905000000000 TL`). Longer runs stay alone: compact TR IBAN bodies (24 digits) are never touched, and a
12-digit run inside a foreign IBAN (`MT84MALT011000012345MTLC…`) loses to the IBAN. EAN-13 probes
(`8690000000001`, `8691234567893`) and a 12-digit order number gave nothing.

**(3) Changed existing tests.** Honest.
- `finders.test.ts` / `test_pii_touching.py` "a long number is not cut": `Kod 1000000014600` now holds a T.C.
  by the ruling, so it moved to the new positive test, and the negative uses a 14-digit run instead. Same claim.
- The multi-pass test: the old `PHONE+MAIL son.` pair no longer needs a second pass (correct under the new
  rule), so the builder added an assertion that one pass finds both, and kept the multi-pass assertions on
  `PHONE+MAIL, son.` (the comma is a free neighbour). The whole-text fallback with `passes=1` is still asserted.
- `test_personal.py`: `1{good}` and `{good}5` moved to the new positive test; the negative now uses 3 glued
  digits. Sample "a T.C. number glued to a digit" flipped from no span to a span, as ruled.

**(4) The lower-case IBAN revert.** Clean. `git diff 3096181~1 2ae14bc` is empty: code, tests, samples and the
parity file are exactly as before 3096181. No half of it is left.

## Findings

1. **should-fix**: `services/access/src/model/finders.ts:172` and `services/record/src/record_service/reader/personal.py:142`.
   **What happens:** a T.C. number with one digit glued on each side (a 13-digit run, `Sıra 1100000001465 x`)
   leaks: only the first and the last 11 digits are tested, not offset 1. **What should happen:** it is masked
   like the one-sided case. **Smallest fix:** for a 13-digit run also test `tcAt(run, 1)` / `_tc_at(run, 1)`,
   with one sample and one negative twin; it adds about 1% more over-masking on 13-digit runs. If the lead keeps
   the ruling's literal "first and last", log it next to the other known gaps instead.

2. **should-fix** (log only): `finders.ts:191`, `personal.py:163`. The 90-without-plus form is compact only:
   `Tel 90 528 123 45 67 ara` still leaks whole. The ruling asked for `905xxxxxxxxx`, so this is within scope as
   built; write it into the known-gaps note with the plates and lower-case IBANs.

No must-fix.

merge as it is
