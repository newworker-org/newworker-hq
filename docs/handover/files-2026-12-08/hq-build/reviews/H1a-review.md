# Review of H1a (`t/H1a-card-finder`, PR 164)

Read: the brief, `CLAUDE.md`, and `git diff origin/main...origin/t/H1a-card-finder` (4 files). I also ran the branch's `personal.py`, copied out of the repository into /tmp, on hand-written inputs.

What holds:

- **The other finders keep their place.** `Kind`, the docstrings and `_FINDERS` (card last) are as the brief asks. The other five finders, `MAX_SPANS`, `as_json` and `mask` are untouched. `_card_ok` checks only the length (13 to 19) and Luhn. It holds no list of brands or issuers.
- **No false positives on Turkish identity numbers, IBANs or phones.** A T.C. number (11 digits, or 3-3-3-2), a phone in every written form (10 or 11 digits, or a `+`/`0090` prefix the look-behind refuses), and a compact IBAN (letters glued before the digits) never reach 13 digits as a run of their own. A grouped IBAN's 22-digit tail fails the length check. In every case where both mark a place, the earlier finder wins it.
- **Linear time.** Only bounded repeats and no nested quantifiers. The extended hostile-runs test adds `"1 "`, `"1-"`, `"123456 "` and `"1234-"` runs of about 1 MB. The bound is the same 2 s the existing test used, so the change makes the test stricter. No existing assertion was removed or loosened.
- **The sample file.** It holds 50 samples: every form, every refusal the brief listed, two and three kinds in one text, an overlap, and astral characters before identifiers. The values come from test space (bank code 00000, 528/299, `.example`, test cards 4111…, 5500 0055 5555 5559, 3782 822463 10005), and the names start with "Örnek". The test reads the file by `parents[3]` from its own place, which is the repository root.

1. **must-fix**: `services/record/src/record_service/reader/personal.py:184` and `:201-206` (`_CARD` grouped form with `_card_spans`). The grouped pattern takes up to 7 groups greedily, Luhn is checked only on the whole match, and `finditer` then moves on past the match's end. So a spaced or dashed card next to any other number is refused whole and never marked, and H1b will send it to the model unmasked. Checked on the branch:
   - `Kart 4111 1111 1111 1111 12/28` → `[]` (an expiry date after the card)
   - `Kart 4111 1111 1111 1111 123` → `[]` (a CVV after it)
   - `Adet 3 4111 1111 1111 1111` → `[]` (a number before it)
   - `Tel 0528 123 45 67 4111 1111 1111 1111` → phone only, the card is missed

   The compact form is not affected: `4111111111111111 12/28` is found. To the question in the brief: yes, "a card followed by a fifth digit group is refused whole" is a miss that matters. A card next to its expiry date or CVV is the most common way a card number appears in a customer message.

   What should happen: when the whole grouped match fails, try the contiguous runs of its groups that hold 13 to 19 digits, longest first and then leftmost, and mark the first that passes Luhn. Then go on searching from the start of the match's second group, not from its end, so a card that begins inside a failed window is still found.

   Smallest fix: loop with `_CARD.search(body, pos)`. On failure, split `m.group()` on its separator, try the sub-runs (at most 7 groups, so at most 28 tries, which stays linear), and set `pos` to the second group's start. Add these four texts to the tests and to `eval/pii/samples.ornek.json`, so H1b copies the same behaviour.

2. **should-fix (the lead's call, a rule of the brief or contract)**: `personal.py:184`. Groups of 1 to 6 digits, 3 to 7 groups, mark any row of space-separated numbers that reaches 13 to 19 digits and happens to pass Luhn, about 1 in 10. Measured: rows like `Satış 412 873 190 655 301 TL` (five 3-digit numbers) were marked `card` in 9.9% of 10,000 random rows. Rows like this are common in text read from spreadsheets and PDF tables, and masking them hides business figures. The same 10% applies to compact 13 to 19 digit order numbers, EAN-13 barcodes and timestamps, and dash-joined ids such as `2024-123456-7890`. The contract fixes those, so they cannot be avoided here. The builder followed the brief exactly. To cut the grouped false positives, the grouped form could be held to real card layouts: a first group of 4, then groups of 4 to 6, with a last group of 1 to 5 (4-4-4-4, 4-6-5, 4-6-4, 4-4-4-4-3). That is a rule the brief and contract do not state today, so ask the lead before changing it.

3. **should-fix**: `eval/pii/samples.ornek.json:289-290`. The plate sample `45 AB 123` uses the letters AB. The brief asks for Q/W/X plates only, and a 45 AB 123 plate can exist. The value was copied from the existing `test_personal.py:150`, which has the same issue, but the new shared file should follow the brief. Smallest fix: use `45 QX 123`, keeping the offsets, which do not change.

merge after fixes
