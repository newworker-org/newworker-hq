# SW4. Privacy: an identifier glued to a word or a number never reaches the model

Written 7 Dec 2026 by the v1 controller, against origin/main f220669. Size M. Rated HIGH. Branch `t/SW4-mask-glued`, worktree `/home/user/wt/SW4`. Run `uv sync --locked --project services/record` too.

Read first: `/mnt/project-files/hq-build/briefs/H1d.md`, the reviews `/mnt/project-files/hq-build/reviews/H1d-review.md` and `H1d-review-2.md`, `docs/contracts/events.md` "Personal data and the model", then the code: `services/access/src/model/mask.ts`, `finders.ts`, `services/record/src/record_service/reader/personal.py`, and the tests `services/record/tests/test_pii_parity.py`, `test_pii_touching.py`, `test_pii_samples.py` and the shared sample file both services read.

## The gap
H1d (PR 193) made the mask and the record finder catch two identifiers that touch each other. A **single** identifier glued to an ordinary word or number still leaks, in both languages:
- a phone glued to a word: "Tel05281234567", "GSM:05321234567ara"
- an IBAN followed at once by an amount or digits: "TR69 0006 2000 0000 0000 0000 01 12.500,00 TL", "TR6900062000000000000000011250"
- a phone and an extension: "0212 555 00 00/123", "02125550000dahili123"
- an e-mail followed by "-" or glued to a word: "ornek@ornek.com.tr-", "ornek@ornek.com.trTel"
- a T.C. kimlik number or a card number glued to letters on either side.
Use only invented values that pass the checksums the finders check; names start with "Örnek".

## What done looks like
1. Each identifier kind is found when letters, digits or punctuation touch it on either side, by the kind's own grammar and checksum (IBAN length by country and mod 97, T.C. kimlik checksum, Luhn, the phone forms the finders already know), never by a word boundary alone. No ordinary number becomes a false hit: an order number of 26 digits that fails mod 97 stays; a 10-digit amount stays.
2. TypeScript and Python give the same spans on the shared sample file. Add every case above and its negative twin to that file; the parity test reads it.
3. **Linear time.** One walk over the text. Tests: 100 KB of glued digits and letters with no identifier, and 100 KB with one every 200 chars, each under 150 ms in TypeScript and under 400 ms in Python; 2,000 chars worst case under 9 ms as today. No nested quantifier that can backtrack.
4. Put-back still works: a masked value comes back in the answer at its own place, and a split block (a value cut by the model's chunk edge) is still handled as H1b and H1d do.
5. Stored `passage.pii` of files read earlier is NOT rescanned here: say so in the PR.

## You own
`services/access/src/model/mask.ts`, `model/finders.ts`, `services/record/src/record_service/reader/personal.py`, the shared sample file and those tests. Nothing else. No contract file changes; if `PII_KINDS` lacks a kind you need, report it.
