# Rulings on the second looks of batch 2 and on T9 (fifth controller, 7 Dec 2026, 10:50 PM Istanbul)

Every must-fix and should-fix in the review named is to be fixed, except as said here.

## SW4b (PR 202, SW4b-review-2.md)
1. As the reviewer suggests: the case-style rule applies only to an IBAN written glued together; an IBAN written in groups of four with a valid mod 97 is found in any case. Both languages, parity fixture, negative twins, and show the false-hit count on the 100 KB filler in the PR body.
2. Fix here: "(+90) …", "(0090) …", "90 - …" in both languages, with twins.
3. Add the 100 KB speed test for each new form, same 200 ms limit.

## SW6 (PR 203, SW6-review-2.md)
1. Rewrite the Checker instruction on the cue the reviewer names: a verb of saying about the text itself (belirtilmemiştir, yer almamaktadır, bahsedilmemiştir about "belgede / metinde / dosyada") is not a fact; a verb of being or having about a thing in the world (borcu yoktur, bulunmamaktadır about a debt, a clause, a licence) is a fact. Drop the example that reads both ways. Keep both fake-provider tests.
2. The cacheable minimum goes into config/ beside the model's route, with the provider page it was read from and the date read (read the page; do not write a number from memory). The code and the test read it from config. If you cannot read the page, leave the comment as it is and say so.
3. The Sorter's mark stays removed (first ruling stands). Drop only the character-count test if it pins nothing true.
4. Fix: whole-word match after Turkish folding, never a substring; a test with a short alias and a common-word thing name.
5. Fix the test so it fails if the file-name rule comes back.

## B6B (PR 204, B6B-review-2.md)
- Must: fix as the review says, no contract change: when the label thing's level is above the fact's, the model gets a neutral label, never the name. Test in a Brain that does not hold level 3 back: the level 3 name is in no request and in no saved report text.
- Should: fix the order so the task that wrote an edition keeps its own handover.

## T9 (PR 205, T9-review.md)
- Must: `git rm 8 9`.
- The three other hex fences use `newFence()`.
- The 429 test asserts `goingAtCool === 2` and `cooled` equal to `[0, 0, 0]` as the review says.
- share-scale: run the 20-run proof and paste it.
- queue-scale, new: the B6B fixer found tonight that the seal hides row counts from the planner, which gave nested loops (each fact against every thing). Run EXPLAIN ANALYZE on the three statements that use the shared `with items as` part in `services/access/src/data/queue.ts` and, if the same thing is there, give the plan what it needs (pick the small side first) without changing what the query returns. Existing queue tests stay untouched and green. If nothing cheaper shows in 20 minutes, leave it and report the plan you saw.
- First merge main into the branch: PR 202 (finders timing) will merge before you finish.
