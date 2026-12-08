# Rulings on the reviews of PRs 212, 213, 214 (8 Dec 2026, sixth controller)

PR 211 (W6B) merged at 28f7e64 after its fix round (all four rulings in W6B-rulings.md done, green). Second look by the lead on the grader level line: the grader states the report's own level (report.sensitivity).

## PR 214 (T9b), T9b-review.md
- Must 1 (queue-scale): fix as the reviewer says: no rolled-back triple update before the decides; take the trigger floor in a way that leaves no dead rows behind the timed decides (after them, or in its own Brain), vacuum between Brains if needed, and assert every decide (the max), not the best of three. If the max cannot hold 3 s on GitHub because of trigger cost alone, assert the service's own share against its measured budget AND print the trigger share, and say so in the PR; the 3 s whole returns with the contract item.
- Must 2 (share-scale): count pages read by `share_unlock()` itself (explain (analyze, buffers) on the call the unlock really makes) against a small fixed limit that does not grow with the number of Brains. Prove it by a run with 10x the other Brains giving the same count.
- Should-fixes: all done (true comments, statement count exactly 5, Python phone check if the twin exists; finders limits from the GitHub numbers printed in the logs).

## PR 213 (SW5b lane 1), SW5b-lane1-review.md
- All four should-fixes. Area labels must stay visible at rest: dots may block thing labels, not area labels. The thing sheet: show the count of the rows it shows, or nothing, never a number that disagrees with its rows on screen. The BrainBar.tsx:29 comment is lane 2's file: lane 2 does it. "Checks only fast": paste GitHub's result.
- GitHub's reds on 213 were chance (queue-scale, which 214 fixes; sheets-paged plan; Chrome not starting). Re-run once after the fix push; a red in a file the branch never touched is reported, not chased.

## PR 212 (SW5b lane 2), SW5b-lane2-review.md
- Merge order: 213 first. Lane 2 then merges origin/main into its branch (merge, never rebase), removes the three lane-1 skips and fixes BrainBar.tsx:29.
- Must 1: do rules 2 to 4 of 2.1 now, in this order, as far as 45 minutes go: Bekleyen, Brains, Brain, Map view, the sheets, Ask, Ekle. One heading per section, no box in a box, a list row is one main line with at most three quiet details, cut labels that repeat their heading. List what is left in the PR. Look at each page you change at 1536x730 as your own check only (no shot set).
- Should-fixes: all done. "Biraz sonra" keeps the daily limit's words. Sabitle at the same size as Biz/Onlar (fix the frame.test regex honestly, not by loosening).
