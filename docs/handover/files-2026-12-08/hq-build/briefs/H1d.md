# H1d: the model's mask and the record service's finder catch identifiers that touch

Branch `t/H1d-mask-touching`, worktree /home/user/wt/H1d. Privacy task. Written 7 Dec 2026 by the controller.

## The fault
Before any model call, `services/access/src/model/mask.ts` masks the spans that `findIdentifiers` (`model/finders.ts`) returns, in one pass. The record service's `services/record/src/record_service/personal.py` is the same algorithm in Python and writes `passage.pii`. Both miss an identifier that touches another one with no space:
- `Ali 0528 123 45 67ornek@example.com` leaves the e-mail.
- `TR14 0000 0001 2345 6789 0123 45ornek@example.com` leaves `TR14 0000 0001 2345 6789 0123`.
- `ornek@example.com0528 123 45 67` finds nothing.
So a phone, e-mail, TC number, IBAN, plate or card can reach a model provider unmasked, and a passage can stay below level 3 when it holds personal data.

## What already exists
PR 191 (branch `t/S4A-guest-door`, commit afb9e60; read its diff with `git show origin/t/S4A-guest-door` paths `services/access/src/share/` and `services/access/src/model/finders.ts`, and the PR body section "Should-fix 2") fixed the same gap for the share page's `scrub`: it masks every span any finder returns (`findAllSpans`), merges spans that overlap or touch, looks for values that touch, and repeats until a pass finds nothing (at most 8 passes, then masks the whole text). Its tests are in `services/access/test/share-unit.test.ts`. PR 191 may merge into main while you work; if it has, build on `findAllSpans` from main. If it has not, do not copy its files: write what you need so that it merges cleanly after 191 (say in your report what will need joining).

## What to build
1. TypeScript: `mask.ts` catches touching identifiers, with the same idea as the share scrub (all spans, merge, touching values, repeat with a bound, then the whole text). The mask's own behaviour must stay: the `[[kind-n]]` marks, the same value getting the same mark within a call, unmasking of replies, split blocks, citations. Read `mask.ts` and its tests fully before you change it.
2. Python: `personal.py` finds the same spans, so `passage.pii` marks them and the passage is level 3.
3. The two must stay equal: extend the parity fixture `eval/pii/parity.ornek.json` (and whatever makes or checks it) with the touching cases: every pair of the six kinds in both orders from `eval/pii/samples.ornek.json`, three in a row, and the three examples above. The samples that must stay unmasked (decoys) must still stay unmasked: a long number must not be cut into a card and a leftover.
4. Tests on both sides, a speed test (a 2,000-character line dense with numbers stays in tens of milliseconds), and no catastrophic regex backtracking.

## Not in scope
No change to `db/migrations`, `docs/contracts`, `packages/contracts`. No re-reading of passages already stored (say in the report whether stored `passage.pii` of old files would differ, so the lead can plan a re-scan). Sample values only, all "Örnek"/example.com.
