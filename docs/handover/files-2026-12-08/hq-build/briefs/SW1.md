# SW1. Bugün and Bekleyen: every row says what it is about

Written 7 Dec 2026 by the v1 controller, against origin/main f220669. Size M. Branch `t/SW1-bugun-rows`, worktree `/home/user/wt/SW1`.

Read the findings **B1, B2, S2, S13, M1, M12** in `/mnt/project-files/hq-audit/2026-12-07-screen-walk.md` (each has where, what happens, what should happen, the fix and the wording) and look at the shots it names in `/mnt/project-files/hq-build/shots/walk-dec07/` (02-bugun.png, 13-clash-group.png, 14-bugun-filter-spot.png, 15-bugun-filter-diger.png, 17-match-open.png, 18-clash-single.png). Those findings are the brief. Fix all six.

## You own
`apps/hq/src/waiting/` (all of it), `services/access/src/data/queue.ts`, `services/access/src/routes/queue.ts` and their tests. Touch nothing else, except to import. Three other builders work now on: Geçmiş, the strip and the counts (places/Live.tsx, shell/Strip.tsx, frame/Counts.tsx, data/live.ts, data/brains.ts); upload, review, changes, sheets, Git search; the mask. If a fix needs one of their files, do not edit it: say so in your report.

## What done looks like
1. A row's title is the fact's short line or the thing's name; the kind is a small label beside it. No row reads only "Onay · Riskli alan: İnsanlar". A spot check row shows the fact's short line (M1).
2. Past 30 open items the list groups by kind and area, each group a head with its count ("Riskli alan: İnsanlar · 40") that opens in place. Reads stay keyed and limited (the contract's queue reads; no offset, no unbounded list). A test with 10,000 items.
3. Match items (B1): Turkish title ("Bu iki şirket aynı mı?" / "Bu iki kişi aynı mı?"), both names side by side with the source of each, buttons "Aynı şirket" / "Farklı şirketler" (and the person form). If the queue reply does not carry the two things' names and sources today and the contract has no field for them, use what the contract's existing reads give (the things' own reads) and list the missing field as a contract need in your report. Do not edit contract files.
4. One clash per pair of facts whichever way round it was written, the newer source always on the Yeni side (S2). A group of one item shows as a single clash (M12).
5. An open item has its own height in the list; it never covers the next row (S13). The design's "grows on top of its neighbours" is for hover only.
6. Layout: clean and calm. A row is one line: title, small label, Brain, age. Generous row height, one filter line, no boxes inside boxes.

If the contract shape of a queue reply must change to do any of this, stop that item and report the exact wording you need.
