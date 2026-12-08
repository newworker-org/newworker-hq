# SW4b review 2 (PR 202, t/SW4b-mask-leftovers): a narrow second look at the fixes

Reviewer: a fresh reviewer, 7 Dec 2026. Read only the fix commits 95a1c01, f8594d5, dc58ffb, 704b42b, 6568cb0, 4346794 (the merge e3ae8d0 and the SW1 commits it brings are not judged). Probes ran from `/tmp/sw4b2-probe` on copies of `finders.ts` (at dc58ffb, 4346794, e3ae8d0 and origin/main) under `node --experimental-transform-types`, and on a copy of `personal.py` at 4346794. No test suite was run.

## Findings

1. **should-fix (lead's call)**: `services/access/src/model/finders.ts` `casesOk` (about line 110) and `services/record/src/record_service/reader/personal.py` `_cases_ok` (about line 72). The style rule still refuses real IBANs that a plain mod 97 check finds. Tried, each with the right check digits, all missed in both languages:
   - one run partly in capitals, a shift slip or caps lock mid-word: `GB80 ORnk 0000 0012 3456 78`, `NL87 OrnK 0417 1643 00`, `GB80 oRnK …`;
   - two letter runs in different styles: a Mauritian IBAN `MU04 Ornk 0101 1010 3030 0200 000M UR` (bank capitalised, currency in capitals), and the same in title case `… Ornk … 000m Ur` (a run in mid-group stays small, so "title" fails).
   What holds: the new rule finds everything the old one-case rule found (all capitals or all small are two of its four styles), so nothing regressed, and Turkish IBANs are never touched (their body is all digits). The rule is identical in both languages (same four flags, ASCII runs, single-letter runs read alike; parity below). Is a miss worse than the false hit it avoids? For a spaced IBAN, yes: the groups of four plus the country's exact length plus mod 97 are already strong, and the false hits the fixer measured (12 in 100 KB) came from a glued random-case filler, not from spaced text. The brief said "mixed-case … by mod 97". Smallest fix, in both files: apply the style rule only to a candidate written compact (glued, the `IBAN_COMPACT` branch of `ibanEnd`); a candidate written in groups of four passes on length and mod 97 in any case. Add `GB80 ORnk 0000 0012 3456 78` as a positive and keep `GB80OrNk00000012345678` (glued) as the negative twin. If the lead keeps the rule as it is, say in the PR which spellings it gives up.

2. **should-fix (not caused by this PR, same family as review 1 finding 2)**: `PHONE` / `HEAD` / `PHONE_HEAD` in both files. `Tel (+90) 528 123 45 67 ara` gives no span on the branch and on origin/main, in TypeScript and Python; `(0090) 528 123 45 67` and `90 - 528 123 45 67` are missed too (TypeScript tried). "(+90)" is the most common printed form of a Turkish number on letterheads and signatures. Smallest fix: allow `\(\+90\)` and `\(0090\)` wherever `\+90|0090` stands (finder, `HEAD`, `PHONE_HEAD`, both languages), with a positive and a twin (`(+90) 628 …`) in the samples; or a follow-up task on the lead's word.

3. **should-fix**: `services/access/test/finders.test.ts` DENSE (about line 317) and the Python twin. The brief asks for a 100 KB time unit per new form; the new "(90)" head and the 1 to 3 spaces after 90 (with the walk widened from 20 to 24 characters) have none. Measured once here: `x(90)   5` 10 ms TS / 58 ms Python, `x90   5` 11 ms / 81 ms, `(90)   (528) 123 45 6` 9 ms / 41 ms at 100 KB, so this is a test gap, not a slow path. Add `["(90) and three spaces again and again", "x(90)   5"]` and `["90 and three spaces again and again", "x90   5"]` in both languages.

## (b) The cheaper walk: same spans

From the diff of 704b42b and 6568cb0:
- The flat arrays hold exactly what `nodes` held: a node is kept under the same condition (a value or an e-mail end), and the back pass reads the same ranges.
- Dropping the sort is safe: each kind has one entry in `ENDS`; places are visited in rising order (`todo.indexOf(1, p + 1)`, every end set lies after its start); each finder gives its ends rising (iban and tc one, phone, plate and card in rising q, the grouped card by rising group then k); e-mail gives one end per place. So `byKind.flat()` is the old (kind, start, end) order; ties only between identical spans.
- `Points` for a text without surrogates: `split("")` equals `Array.from`, the two tables are the identity, the class holds no mutable state, and `blanked` keeps the code point count (the blank is one BMP character), so reusing `work` for a stretch `[0, n)` equals building a new `Points` of the same text.
- `ibanOk` in place: `letterAt` maps only A to Z and a to z (`| 32`), the rotation reads the same characters as the moved copy, and the case style is an AND moved to the end.
- Checked: 20,000 random glued strings of 31 pieces (phones in every form, T.C. runs, compact, spaced and mixed-case IBANs, cards, e-mails, `@a.bc4`, `AD12`, an emoji, `Ş`, line breaks, brackets, values at the start and the end, overlapping candidates), dc58ffb against 4346794: **0 differences**. I found no input where old and new differ.

## (c) The timing test

- The 100 KB line is still asserted below 200 ms on a real 100,000-character run, every unit; the 2,000 line still below 10 ms. No limit raised.
- The measurement changed: best of 3 became best of 5, after two warm-ups of the short line and one of the long line. A mild loosening of the measuring, not of the limit; honest on a shared machine, and the profile-driven speed-up (fixer: 64 to 86 ms down to 35 to 39 ms) is real by the walk above.
- The growth bound (2,000 against 100,000, 300 where linear is 50, about n^1.46) is justified by the measured 86 to 142 and adds a guard; it is mostly redundant with the 200 ms limit, harmless.
- No other existing test was changed, loosened or removed in the fix commits (no `-` lines in any test file outside the timing block). One sample was replaced: the negative `nl12aBcD0123456789` left the samples; it failed mod 97 anyway (rest 91), so it tested nothing the new twin `GB80 OrNk …` (right check, random case) does not test better. Honest.

## (d) Parity

- 8,000 random glued strings built from the new forms (`(90)`, `(90)528`, 1 to 4 spaces, a line break after 90, `(90)   (528)`, mixed-case and caps-lock IBANs, a no-break space) through `findIdentifiers` and `personal.find`: **0 mismatches**. `_iban_at` reads as `ibanAt`; the 24-character phone walk, the `{1,3}` spaces and the `\(90\)` head are the same in both.
- Fixture: `(90) 528 …` and `90  528 …` are positives with twins `(90) 628 …` (wrong area) and four spaces; the mixed-case IBAN `Gb80 Ornk …` with twins wrong check and random case. The caps-lock style (`gB80 oRNK`), `(90)528` glued, `1(90)` and the line break after 90 have positive or negative cases in both test files but not in the shared samples; adding them is cheap but not required.

merge after fixes
