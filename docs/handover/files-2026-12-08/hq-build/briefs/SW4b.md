# SW4b. Privacy leftovers: the four forms the mask still misses

Written 7 Dec 2026 by the v1 controller, against origin/main after PR 199. Size M. HIGH. Branch `t/SW4b-mask-leftovers`, worktree `/home/user/wt/SW4b`. Run `uv sync --locked --project services/record` too.

Read first: `/mnt/project-files/hq-build/briefs/SW4.md`, the reviews `/mnt/project-files/hq-build/reviews/SW4-review.md` and `SW4-review-2.md`, PR 199's body (`gh api repos/newworker-org/newworker-hq/pulls/199 --jq .body`), `docs/contracts/events.md` "Personal data and the model", then `services/access/src/model/finders.ts`, `mask.ts`, `services/access/src/share/scrub.ts`, `services/record/src/record_service/reader/personal.py` and the pii tests.

## Still leaking after PR 199 (fix all four, in this order)
1. **Lower-case and mixed-case IBANs** ("tr69 0006 2000 …", "Tr6900062…"), by mod 97. The last try passed in the finders but broke the glued-pair test of `src/share/scrub.ts`: you own that file too. Teach it small letters without making it slower; its speed test stays as it is.
2. **A T.C. kimlik number with a digit glued on each side** (a 13-digit run where the middle 11 pass the checksum): check every 11-digit window of a 12 to 14 digit run.
3. **A phone written spaced with the country code and no plus**: "90 528 123 45 67", "90 (528) 123 45 67".
4. **Plates without a space** ("34ABC123", "06AB1234"), glued or not: province 01 to 81, then 1 to 3 letters (no Q, W, X; Turkish plates use no Ç, Ş, İ, Ö, Ü, Ğ), then 2 to 4 digits, with the real length rules of Turkish plates (1 letter: 4 digits; 2 letters: 3 or 4 digits; 3 letters: 2 or 3 digits). Measure the false-hit rate on the Örnek archive's text (`pnpm` script of P0, set `ci`, seed 1; see `/mnt/project-files/hq-build/run6/tools/` for how the archive is made) and on 100 KB of product-code-like text; put both numbers in the PR. If plates cannot be found without hiding ordinary product codes at a rate above 1 in 1,000 tokens, stop, leave plates out and report the numbers: the lead rules.

## Rules of the work
Each form by grammar and checksum, a positive and a negative twin in the shared sample file, TypeScript and Python the same spans (parity test), one linear walk, a 100 KB time test per new form inside the limits already in the test files (never raise a limit), put-back still exact at block edges. Invented values only; names start with "Örnek".

## You own
`services/access/src/model/finders.ts`, `mask.ts`, `services/access/src/share/scrub.ts`, `services/record/src/record_service/reader/personal.py`, the shared sample file and their tests. Nothing else.
