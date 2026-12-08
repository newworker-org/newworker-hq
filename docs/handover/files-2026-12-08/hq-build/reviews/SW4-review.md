# SW4 review: an identifier glued to a word or a number (PR 199, t/SW4-mask-glued at fdf61a5)

Reviewed against origin/main f220669 and the brief `/mnt/project-files/hq-build/briefs/SW4.md`. I probed the
built TypeScript finder (esbuild of `services/access/src/model/finders.ts` from the worktree, in a scratch
folder) and `personal.py` (loaded alone) with about 90 strings of my own, then timed both finders. Nothing in
the repo was edited or run.

What holds up:
- **Leaks:** every case in the brief is masked in both languages. I also tried IBANs of TR, DE, NL, GB and FR
  (FR has a letter in its body), compact and in groups, glued on both sides to letters, digits, Turkish
  letters (`ŞTR…Ğ`, `ıTR… ı`), an amount, another IBAN, a phone or a card, and with a line break between
  groups. I tried T.C. numbers whole and in groups between letters, cards whole and in groups between
  letters, and phones in the `+90`, `(0532)`, dotted and wrapped forms, glued to words. I tried e-mail
  addresses with Turkish letters and capitals (`İLETİŞİM@ÖRNEK.COM.TR`), with a glued word, digit, `-` or
  `.Tel` after them, and two addresses glued together. All of these were masked.
- **False hits:** I tried an order number of 26 digits, a 10-digit amount glued to TL, an IBAN that fails
  mod 97, `TR12ABCD`, all-zero IBAN shapes, an EAN-13 barcode, an ISBN, a reference of 20 digits and
  `05321234567890`. None was marked.
- **Parity:** TypeScript and Python gave the same spans on every probe.
- **Put-back:** the mask tests show that a glued value comes back at its own place, and that an IBAN cut by a
  block's edge comes back too (`model-mask.test.ts`). `mask.ts` is unchanged, and it joins blocks with a
  line break, which the IBAN and phone readers accept.
- **Time:** the time is linear. From 25 KB to 400 KB the time per 100 KB stays at 41 to 75 ms, with no
  quadratic growth. Each IBAN head reads at most 34 characters, and each `@` reads at most 64 back.
- **PR text:** the PR says that stored `passage.pii` is not rescanned, as the brief asks.

## Findings

1. **must-fix**: `services/access/src/model/finders.ts:816` (`touches`), used at :848 and :859. The same
   pattern is in `services/record/src/record_service/reader/personal.py:736`, used at :704 and :716.

   **What happens:** the two dense tests are red: "an @ before every short address" took 248 ms and "an
   address glued to a digit" took 205 ms, against a limit of 200 ms. On main these units yield no values at
   all. Now each `a@b.cd` / `4@a.bc` is an address, so 100 KB holds 14,000 to 16,000 spans that abut each
   other. `touches()` counts a neighbour as "touching" even when that neighbour lies inside another found
   span. So every span is counted as touched, and `findIdentifiers` runs a whole second `onePass`: a new
   `Points` over the blanked 100 KB, then `touching()` again over windows that cover the whole text. That
   second pass is the hot spot.

   My measurements, best of 15 runs, 100 KB, one machine:

   | Unit | main | branch | branch with `passes=1` |
   | --- | --- | --- | --- |
   | `a@b.cd1` | 20 ms | 35–44 ms | 25 ms |
   | `@a.bc4` | 20–26 ms | 39–44 ms | 30 ms |

   So the second pass is the doubling the builder saw. I tried the fix below in a scratch copy, and the full
   time fell to about the time of one pass, with identical spans on all my probes.

   **What should happen:** both tests pass under the unchanged limits of 10 ms and 200 ms.

   **Smallest fix:** in `touches`, do not count a neighbour that lies inside another span of the same pass.
   Blanking both spans frees nothing between them, so this is sound. Build one `Uint8Array` cover from
   `found` per pass and test `cover[s.start-1]` and `cover[s.end]`. Mirror the change in `_touches` for
   parity. Secondary, and cheap: in `onePass` (:748 and :756), `taken.subarray(a, b).includes(…)` allocates a
   view per span, about 30,000 per call here. Use a plain loop. Do not raise the limits.

2. **should-fix**: `finders.ts:139` (TC) and `personal.py:115`, and the sample
   `eval/pii/samples.ornek.json:839` ("Glued twin: a T.C. number glued to a digit").

   **What happens:** a T.C. number that touches a digit leaks. `110000000146` ("Sıra 1" glued to the TCKN
   column, which is common when a PDF table is read into text) is not marked, and the sample now records
   that leak as correct. Criterion 1 of the brief says "digits … touch it on either side, by the kind's own
   checksum". The T.C. number has two check digits, so it can be told apart, unlike a phone.

   **Smallest fix:** in a run of exactly 12 or 13 digits, also test the first 11 and the last 11 digits
   with the T.C. check, and mark the value that passes. If both pass, mark the whole run. That would mark
   about 1 in 100 ordinary 12- or 13-digit numbers, which only over-masks. Longer runs (the 26-digit order
   number) stay alone. If the controller rejects this trade, write the gap into `docs/contracts/events.md`
   "Personal data and the model" so that it is a recorded decision and not just a sample. Cards (Luhn
   passes 1 in 10) and phones (no check) glued to a digit are rightly left, but they also belong in that
   note.

3. **should-fix**: `finders.ts:166` (PHONE) and `personal.py:136`.

   **What happens:** `905321234567`, the `+90` form written without the plus (WhatsApp exports and CRM
   fields), is not found. Its `0` is preceded by the digit `9`, so the number leaks whole. This gap is older
   than this PR, but it is the most common way a digit touches a Turkish phone.

   **Smallest fix:** add `90` (with no `+` and no digit before it) as a trunk next to `\+90|0090|0`, only
   when exactly 10 national digits starting 2 to 5 follow and no digit follows them. Add one positive and
   one negative sample.

4. **should-fix**: `finders.ts:233` (PLATE) and `personal.py:195`.

   **What happens:** plates glued to letters are not found (`Plaka34ABC123`). More important, a compact
   plate with no space is never found, even when it stands alone (`34ABC123`, ` 34ABC123 `), because a
   space after the province is required. That gap is older than this PR. It is low-sensitivity data, but
   it is a whole plate that leaks.

   **Smallest fix:** make the space after the province optional (`${WS_LINE}?`), keep the digit and
   letter boundary on the left, and let a letter on the left count only when the province's first digit
   follows it (`Plaka34…`). Keep `NOT_A_PLATE`. Add twins such as `ISO9001` and `A4` paper sizes. If this is
   judged out of scope, say so in the PR.

5. **should-fix**: `finders.ts:60` (IBAN_START) and `personal.py:45`.

   **What happens:** a lower-case or mixed-case IBAN (`tr40 0006 …`, `Tr40…`) is not found, and it leaks
   whole. This gap is older than this PR, but the brief asks for upper and lower case to be checked.

   **Smallest fix:** match `[A-Za-z]{2}[0-9]{2}` and accept `[A-Za-z0-9]` in the body. Fold the case
   before the length lookup and before mod 97, and keep the original span for the mask. Mixed-case runs
   inside words give extra candidates, but length plus mod 97 keeps false hits near 1 in 97 per candidate
   with a real country code. Mirror the change in Python and add samples.

6. **Changed tests (all honest).**
   - In `test_personal.py`:
     - `x{IBAN}` and `{IBAN}7` were turned from refusals into finds, and the test was renamed.
     - The negatives `A{T.C.}`, `A{card}`, `{card}B`, `_{card}` and `-{card}` were removed or turned into
       finds, and new positive tests were added for them.
     - `.ab@…` now finds `ab@…`.
     - The all-zero `TR` 27-character and `DE` 23-character refusals were changed to bodies of 1s: with
       zeros, the first 26 or 22 characters are a valid IBAN, which must now be found.
   - In `samples.ornek.json` and `parity.ornek.json`, the "digit run glued to letters" refusal now expects
     the three cards, and the `+`/`-` refusal was split into two samples.

   Each change follows the brief's new rule. No timing limit was raised: the dense tests keep 10 ms and
   200 ms, and the new tests use the brief's 9 ms, 150 ms and 400 ms. Nothing was skipped. The only
   weakening is the new negative sample of finding 2, which turns a known leak into an expectation.

merge after fixes
