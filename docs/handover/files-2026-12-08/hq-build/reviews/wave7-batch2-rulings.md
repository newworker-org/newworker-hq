# Rulings on the batch 2 reviews (controller, 7 Dec 2026, 9:10 PM Istanbul)

Every must-fix and should-fix is to be fixed, except as said here.

## W5B (PR 201, W5B-review.md)
Fix all nine. Shots at 1536x730 only, into /mnt/project-files/hq-build/shots/W5B/ with LIST.txt; skip them if they cost more than 10 minutes and say so. The scale test goes back to the brief's limit; if it cannot hold, report the number, do not raise it.

## SW6 (PR 203, SW6-review.md)
- Must 1: take the code regex OUT. No code drops a sentence for its verbs. The rule lives in `workers/checker.yaml` as one instruction (a sentence that only reports what the document leaves out, about the document itself, is not a fact; a sentence that states an absence in the world, such as "vergi borcu bulunmamaktadır" or "ceza maddesi yoktur", IS a fact), with fake-provider tests for both sides.
- Must 2: REVERT the file-name rule whole. A thing named like its file stays. S12(b) is logged as open for a design.
- Must 3: no padding. If the stable part of the request (instructions plus any shared rules or schema text already sent on every call) reaches the model's minimum when it stands first and whole before the mark, order it so and test the request shape. If it cannot reach the minimum honestly, remove the mark from those two calls and write in the PR: "Checker and Sorter instructions are under the cacheable minimum; no caching". Either way say which.
- Should-fix: all.

## B6B (PR 204, B6B-review.md)
- Must: fix as the review says, with the 23-tries test, and make the round's count match what the handler can write from (same exclusions), so a first try cannot end "nothing to write" on a scope the round picked.
- Should-fix: all. The scale test is the brief's: 100,000 facts inside 2 s. If it cannot hold, do not loosen it: report the measured number and where the time goes.
- The number check: "500" must not pass against "2.500" (Turkish thousands and decimals read as numbers, compared as numbers).

## SW4b (PR 202, SW4b-review.md)
- Plates stay out (59 false hits per 1,000 product-code tokens). Logged.
- The red timing test: the reviewer found no cause in this branch. Re-run GitHub's failed job once (`gh api -X POST repos/newworker-org/newworker-hq/actions/runs/<run id>/rerun-failed-jobs`). If green, fine. If red again, stop and report; do not touch the limit.
- Should 1, 2, 3: fix. Should 4 (a T.C. window in random 14-digit runs): accepted as it is.
