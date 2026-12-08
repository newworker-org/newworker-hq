# Review of PR 193, `t/H1d-mask-touching` (head a539c38)

Fresh privacy review against `briefs/H1d.md`. Read: the diff (without the parity fixture's rows), `mask.ts`, both finders, the tests, the PR body. Probed old (origin/main) and new copies of `finders.ts`, `mask.ts` and `personal.py` side by side in a folder under /tmp (deleted afterwards). No model call, no database.

## What was probed, and what held

- **Regressions (old masked, new does not):** none. I compared the covered characters of old and new, on both sides, over 19,500 random texts: sample values glued to values, values glued to decoys, decoys only, and a character-level fuzz with digits, `@ . - + ( )`, NEL, U+2028, U+00A0, U+001F, U+FEFF, emoji, `İ ı ß ö`, Arabic and full-width digits. In every text the new code covered every character the old code covered.
- **TypeScript and Python disagreeing:** none. All 19,500 random texts gave the same spans (in code points) on both sides, and both match the 2,912 rows of `eval/pii/parity.ornek.json`. The fixture is made by `eval/pii/parity.py` from the samples, so it is Python's answer, and the stale check stays.
- **Values touching values:** in 3,000 texts where values touch only other values, 3 still leaked. All 3 are a card in dashes after a space-separated group of digits (`… 6544 4111-1111-1111-1111`). The mixed-separator refusal rule causes this, and it also happens on main. Values at the start or end of the text, chains of 3 to 120, and IBAN, plate and T.C. in groups all came out whole.
- **Decoys and over-masking:** on 4,000 texts of prices, dates, order numbers, digit runs and groups glued together, new and old marked exactly the same 13 spans. A long number is not cut into a card and a leftover. The new extra coverage I saw was values, plus a joined span where an e-mail's local part already ran over a date (`12.03.2025-fatma@…`), as the e-mail finder does on main.
- **Marks and unmasking:** on 999 requests of three neighbouring text blocks, each block's place was kept and the reply came back as it was sent. No identifier was found in what went out. The only mismatches were one value written two ways (spaces, then U+001F), which came back the first way it was met. That is the documented rule.
- **Tests:** no existing test was removed, skipped or loosened. In the existing test files only two import lines changed.
- **Stored `passage.pii`:** the PR body says it plainly: stored rows of old files would differ, with more spans, and some passages would rise to level 3. The lead must plan a re-scan.

## Findings

1. **must-fix**, `services/access/src/model/finders.ts:393` (`touching`, chiefly `endsAt` 576, `runFrom` 599 and `more` 630) and `services/record/src/record_service/reader/personal.py:464` (`_touching`, `ends_at` 535, `run_from` 560, `more` 590). **Text dense with `@` and digits, with no white space, is very slow.** After an `@`, almost every place up to 254 characters on is a place where an e-mail may end. At each such place the code runs all six finders over a window of up to 256 characters, and `more`/`runFrom` walk up to 254 places for each value. The cost is about 0.5 ms a character in TypeScript, and about five times that in Python. On main the same texts take 0 to 8 ms.
   - `a@b.co4111111111111111` repeated: 2,000 chars take 1.1 s (TS) and 3.6 s (Py); 20,000 take 11.9 s and 40.8 s; **100 KB takes 57.7 s in TS** (Python would take several minutes).
   - Realistic input, minified JSON such as `{"mail":"ornek@example.com","card":"4111111111111111","tel":"05281234567"},` repeated: 2,000 chars take 183 ms (TS) and 471 ms (Py); **100 KB takes 6.1 s in TS**; 20 KB takes 5.2 s in Py.
   - Other shapes at 2,000 chars in TS: `a@b.cd1` 0.69 s (3.5 s in Py), `@a.bc4` 0.69 s, `ornek@example.com|5500005555555559|` 0.26 s.

   This fails the brief's own bar, "a 2,000-character line … stays in tens of milliseconds". The new speed tests do not catch it, because their line holds only a few e-mails. `maskRequest` runs synchronously on the access service's single event loop for every model call, and it masks tool results too. So one JSON tool result or one hostile uploaded file stalls every request of every Brain for seconds to a minute. In the record service, every passage of a hostile file costs seconds.

   **What should happen:** time that is linear in the length with a small constant, whatever the text.

   **Smallest fix:** give `touching` a work budget on both sides, such as at most a few window scans for each 100 characters. When the budget runs out, mark the run of non-white-space characters around the remaining places as one value, in the spirit of the existing `MAX_PASSES` fallback. Add a speed test on both sides with `@`-dense lines (an e-mail glued to a card, repeated, and the minified JSON above) at 2,000 chars and at 100 KB. A cheaper alternative: precompute the e-mail spans once per window start, rather than running every finder per place.

2. **should-fix**, `finders.ts` `onePass` / `joined` and `personal.py` `_one_pass` / `_joined`. **A joined span takes the kind of its first winner, so the label can be wrong.** For example, `efe@ornek.example05281234567fatma@ornek.example` becomes one `phone` span covering two e-mails, and `34 QX 1234DE36…fatma@ornek.example` becomes one `iban`. Nothing leaks: every character is masked and comes back whole. But the model reads `[[phone-1]]` where there was an e-mail, and `passage.pii` stores the wrong kind. On main, the same texts leaked part of the e-mail, so this is still a gain. **Smallest fix:** document it in both files, or give a join of mixed kinds the kind that covers the most characters. Not a merge blocker.

## The two gaps the builder names

- **A value glued to an ordinary word or number** (`Tel05281234567`, `TC10000000146`, `Örnek0528 123 45 67`, `ornek@example.com456`): this was already a gap on main. Every example leaks on main and on the branch, so it is a follow-up, not a finding against this PR. **It is serious.** One letter glued to the start of a chain leaks the whole chain. In the fuzz, `ATR14 0000 0001 2345\n6789 0123 450528-123-45-67TR950000000100000001460000 34 QX 1234` went out with four values in clear. A chain that ends glued to a word leaks its last values. Text taken from PDFs and OCR often loses spaces exactly like this. Give it a high-priority follow-up task, for example with labels such as `Tel`, `TC`, `IBAN` and `No` treated as a boundary, and a trailing word allowed after a value that is whole.
- **An e-mail followed by `-`** (`ornek@example.com-`, `mail:ornek@example.com-Örnek`): this was already a gap on main. The whole address leaks on both, because of the `(?![\w-])` lookahead of the e-mail pattern. It is a follow-up of medium-low weight: rarer than the first gap, and the fix is small (let a trailing `-` end the match and strip it, as `.` and `,` are stripped today, on both sides and in the fixture).

merge after fixes
