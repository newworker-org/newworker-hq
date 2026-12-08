# Second review of PR 193, `t/H1d-mask-touching`: the fix round only (a539c38..1a5a759)

Narrow second look at commits cb54589 (one walk over the text instead of the window search) and 1a5a759 (a joined span takes the kind of its longest part). The parity fixture's rows and the later merge of main were left out. `mask.ts` did not change in the fix round. I copied `finders.ts`, `mask.ts` and `personal.py` at origin/main, a539c38 and 1a5a759 into a folder under /tmp, ran them side by side with tsx and python, and deleted the folder afterwards. No model call, no database, no worktree touched.

## What was probed, and what held

1. **Regression against main: none.** 55,000 random texts in four sets: 24,000 mixing the six kinds of sample value, decoy fragments, words, short numbers, punctuation and odd characters, glued or spaced; 9,000 long chains (2 to 14 values with heads and tails such as `Tel`, `1`, `05281`, ` TL`) and a character-level fuzz around values; 12,000 decoy-only texts (digit runs of 1 to 40, dates, prices, order numbers, groups of four); 10,000 Unicode-heavy texts (Arabic, Devanagari, Bengali and full-width digits, `²`, `Ⅻ`, `①`, combining marks, ZWJ, NEL, U+2028, U+3000). In every text, in both languages, 1a5a759 covers every character that main covers. Masking with `maskRequest` and scanning the result again found 14 texts with a value left in TypeScript. All 14 leak on main and on a539c38 too. They are the known case of a card in dashes after a space-separated group of digits.
2. **Against a539c38: one shape lost, the one the fixer names. It is acceptable.**
   - Shape: a chain of about 9 or more values glued with no space, whose last value is glued to a leftover number. For example `05281234567` repeated 10 times and then `05281` or `1`. In the fuzz: `…TR14 0000 0001 2345 6789 0123 4506 W1234510000000146…ali.veli@ornek.example4111 1111 1111 1111DE36 0000 0000 0000 0000 000528 123 45 671`, eight glued values, then a phone glued to `1`.
   - a539c38 masked those values only because its "take the run so far after 8 values" rule cut in. With 9 phones or fewer and a leftover, a539c38 left everything too (checked for k = 1, 2, 3, 5, 7, 8, 9). Main leaves exactly the same characters unmasked as 1a5a759 in every case I tried.
   - No other shape: in all 55,000 texts this was the only text where a539c38 covered a character that 1a5a759 does not.
   - How likely: a run of nine identifiers with no space at all, ending glued to a number, is very rare in real text. The real risk is the wider gap behind it, which this round neither causes nor changes. A single value glued to a number leaks whole on all three versions: `TR14…2345100` (an IBAN followed by an amount), `05281234567123` (a phone followed by an extension), `4111111111111111500TL`, `ornek@example.com1`. Bank statements and tables read from PDFs glue columns like this. That belongs to the follow-up task for "a value glued to a word or number". It should be high priority, as the first review said.
3. **TypeScript and Python agree.** Kinds and offsets (in code points) were identical on all 55,000 texts and on the shape lists below.
4. **Speed: nothing slow found.** I tried 70 shapes, each repeated to 2,000 characters and to 100 KB, with no white space. They covered `@`-dense text, `a@b.cd`, `a@b.cd1`, 60-character local parts, 9 labels of 24 letters, `AB12@…`, digits, `+`, `+90`, `(05`, `4-`, `4111 `, `0528.`, `TR14 0000 `, `34 QX `, thin and no-break spaces, Unicode digits, minified JSON, and hand-built worst cases (a phone chain as a local part before 9 labels of 24 letters, each a possible end).
   - TypeScript: at most 8.7 ms at 2,000 characters and 225 ms at 100 KB.
   - Python: at most 8.0 ms at 2,000 characters and 545 ms at 100 KB. The worst was `a@b.cdefghijklmnopqrstuvwx` repeated.
   - Both stay inside 50 ms and 1 s. The new speed tests use limits of about 5 times what they measure, which looks stable.
5. **Kind of a joined span: right.** The rule is the same in both languages: the longest part wins, ties go to the earlier kind, then to the earlier start. In 33,000 `maskRequest` round trips (two blocks per request), every placeholder's kind matched the span's kind. The reply came back as sent, except for one value written two ways, which comes back the first way it was met (the documented rule, also seen in the first review).
6. **Over-masking: nothing new for decoys.** Of the 12,000 decoy-only texts, main marks 253 and a539c38 and 1a5a759 both mark 254. A long number is not cut into a card and a leftover. One new effect comes from the rule "a card may start at a group inside a dash run". A 32-digit run after `NNN-` that is two Luhn-valid cards (`997-41111111111111115555111100551111`, `Order 2024-4111…`) is now marked as two cards. The same run with no dash in front was already marked so by a539c38. A lone card after `12-` stays unmarked on all three versions. This is harmless for privacy and rare, so it is a note, not a finding.
7. **Tests: nothing loosened or removed.** Both test files only gain tests: the joined-kind cases, five speed shapes at 2,000 characters and 100 KB, and "every value of minified JSON". No existing assertion changed.

## Findings

None at must-fix or should-fix level for this round.

Notes for the follow-up task (not against this PR):
- A value glued to a trailing number or word leaks whole on main, on a539c38 and on 1a5a759. Examples: an IBAN followed by an amount, a phone followed by an extension, a card followed by `500TL`. The lost long-chain shape of point 2 is one instance of it. Give the follow-up high priority.
- A card in dashes after a space-separated group of digits (`… 0528 123 45 67 3782-822463-10005`, `67 4111-1111-1111-1111`) still leaks, as on main.

merge as it is
