# Rulings on the batch 1 reviews (controller, 7 Dec 2026, 6:25 PM Istanbul)

Every must-fix and should-fix in the four reviews is to be fixed, except as said here.

## SW1 (PR 198, review SW1-review.md)
- Must 1: fix in the service. New and old are decided by the source files' dates in `data/queue.ts`, for single and group decisions; a pair present both ways round is one decision. DB test: after "Yenisi geçsin" the newer file's fact is live and the older is not; after "Eskisi kalsın" the reverse; a both-ways pair.
- Must 2: you MAY edit `apps/hq/src/review/rank.ts` and its test only (rank on the headline part, with a test that pins the money-first order on packed titles). No other file of `review/`.
- Packing: strip U+001F from every part in the service before joining; test it.
- Level 3 names in the packed title: not fixed now (every reader is level 4 in v1). Add a comment at the packing site naming the risk; it goes on the contract list.

## SW2 (PR 196, review SW2-review.md)
- Must 1: no count walks the Brain's claims on load. Counts come from the kept sums (`tally_sum`, api.md:71). Order of preference: (a) existing keys that give live facts without gap claims and open questions; (b) if data.md leaves tally keys free to the access service, keep one more key as work lands and backfill it in the same code path the existing keys use (no migration); (c) if neither is allowed, keep the screens on the existing sums, do NOT walk claims, and report the exact contract wording needed. Wire the bar, the picker and Beyinler to the one function; a test asserts they agree. Review, sheets and Map are wired later by their owners.
- Must 2 and 3: `BrainCard.gaps` keeps the meaning api.md:34 gives it, always. On screen "boşluk" is ONE thing everywhere you own: open questions (holes), the same number Gruplar and the Map show. Use the card's `holes` (H3b) for it.
- Must 4: costs. If the contract lets the fields be absent, leave them out server side for roles that may not see them; if not, keep the screen hiding them and report the wording. Do not edit contract files.
- The rule change "a gap claim no longer closes an open question": REVERT it. One rule in all four files (brains, guest, sheets, rounds), the old one. Logged for a ruling.
- Geçmiş at 200 rows: accepted as it is (bounded); not a finding.
- Run `fast` to the end before the push.

## SW3 (PR 197, review SW3-review.md)
- Must 1: reproduce on the server first: a DB test with a drop holding one new file and one seen file, then read the review counts. Find where the seen file becomes "Okunamayan" (the review's problems filter, `data/review.ts` or `data/uploads.ts`) and fix it there; keep the screen change only if it is still true.
- Must 2: reopen only a drop the signed-in person started, that is unfinished AND showed activity in the last 10 minutes. A stale `sending` drop is never reopened; it shows in the recent list as "Yarım kaldı".
- `startFix` target check: also the asker's level, the sections, and a removed file, inside the sealed transaction. Tests for each.
- Do NOT touch `apps/hq/src/review/rank.ts` (another fixer has it).

## SW4 (PR 199, review SW4-review.md)
- Must: fix `touches` / `_touches` as the review says, drop the per-span `subarray`. Limits stay.
- All four should-fix are to be FIXED, each by grammar and checksum, with a negative twin in the shared sample file and parity kept: a T.C. number inside a 12 to 13 digit run (first and last 11 digits, checksum); `905xxxxxxxxx` without the plus; plates without a space (province 01 to 81, 1 to 3 letters, 2 to 4 digits, total length rules of the Turkish plate; show the false-hit rate on the Örnek archive's text in the PR); lower-case IBANs (mod 97).
- Time tests must stay green; add one for each new form.
