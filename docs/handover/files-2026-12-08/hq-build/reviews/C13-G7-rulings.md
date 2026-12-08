# Rulings, 8 Dec 2026, eighth controller

## C13a (PR 228), C13a-review.md: fix the 3 musts; shoulds 1 to 10 fixed where each is a wording change of a line or two, else listed in the PR body as left for later with why.
- Must 1 (prospectPage.expires_at cannot be filled): C13b's share function that serves the page also returns the link's own expires_at (no new right, the guest's own link). If that is more than a few lines of SQL, drop the field from C13a instead and list it.
- Must 2 (room facts shown before approval): a guest reads only what a person approved. The contract says: a link serves the facts of the frozen room edition it was made for (the facts that edition cites, and the Map built from them), never facts marked room later. Make the smallest change that gives that: wording in C13a, and in C13b the share functions' filter if they read room facts by mark alone. A probe or test: a fact marked room after the edition was frozen is not on the guest's Map.
- Must 3 (QueueLine level rule): every text a QueueLine carries (name, headline, group, source file names) shows only to a reader at or above that text's level; say how each field's level is found.

## C13b (PR 229), C13b-review.md: fix the must and both shoulds
- Must: make the 5,000-fact level write fast again without raising the 10 s limit (EXECUTE inside tally_claims_changed so it plans per call, or a set enable_nestloop off on the function; measure, paste before and after on GitHub's run).
- Should 1: brain_id among the compared columns. Should 2: p75's exception names the full signature; p477 fails if a second function of that name appears.

## G7 (worker loop on a Cloudflare container; esad picked it 8 Dec 11:54 AM Istanbul): every pick of G7.md's seven questions stands. Q6 (Ask on the Worker answers 503) becomes a follow-up task after G7E.
