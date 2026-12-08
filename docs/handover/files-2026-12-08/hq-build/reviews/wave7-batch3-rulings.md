# Rulings on the batch 3 reviews (fifth controller, 8 Dec 2026, 12:50 AM Istanbul)

Every must-fix and should-fix in the review named is to be fixed, except as said here.

## W5C (PR 206, W5C-review.md)
- Must: no contract change. Right before the POST, read `GET research` fresh (not the cache). If a round is open, do not send: show "Bir tur zaten sürüyor." and keep the person's note and rows as typed. After a 202 whose `task_id` is a round that was already in the fresh list as open, the same sentence, never "Araştırma başladı". Tests for both, with two tabs simulated by the mock. The race that is left (a round opened between the read and the POST) goes on the contract list ("the 202 says whether the round was already open"): write it in the PR body.
- Should: all four. The 13 labels go to sentence case, and take `research/` out of the exception in `look.test.ts` if PR 208 has merged into your branch; if it has not, say so. After "Tümü" the list scrolls inside its own height so the form stays on screen at 1536x730.

## B6C (PR 207, B6C-review.md)
- Must: an edition opened by `?baski=` shows only when its scope and key are this page's; otherwise the not-found sentence. Test with the whole-Brain edition's id on a thing page, another thing's, and a drop summary's.
- Should: all ten. The send lock holds until the page has redrawn with the running state.

## SW5 (PR 208, SW5-review.md)
- Must: fix both labels and make the capitals check see them (say why it missed them).
- The two tests that now check less go back to what they checked: `frame.test.tsx` refuses "DURDUR" again (or its sentence-case twin if the label changed: then it refuses both spellings where the old test refused one), and `ask.test.tsx` checks again that `k` saves the answer.
- Should: all. "What is left for a second builder" is NOT yours; leave it.

## W6A (PR 209, W6A-review.md) — fix round NOT started
- Must: the title and every tag get the same drop as the fields (a part citing a `~people` fact or a fact of level 3 or more is dropped). Test: a person's name in a cited people fact never reaches `share_card()`'s title or tags.
- Should: all five. The call's stated level counts the stored `who` values it sends too. A root that throws after `done()` gets no close (Question 10). The missing tests and the scale test are written.
- Then a narrow second look (privacy, money).

## SL1a (PR 210, SL1a-review.md) — fix round NOT started; do not merge before both musts and a second look
- Must 1: a file longer than what the model was sent stays 3. No sampling: the model never levels text it did not read.
- Must 2: ANY passage marked with personal data keeps the whole file at 3, until SL1b lets a person see and correct the level.
- Should 3: fix (digits glued to the word, the fuller Turkish personnel word list).
- Should 4: a file whose passages were cut before the mask fixes of 7 Dec stays 3 if the code can tell (a date on the record or passage); if it cannot, report what would be needed.
- Should 5: until SL1b the model may only answer 2 or "keep 3". It never sets 4.
- Should 6 goes on the contract list (wording of intake.md and worker.md).
- Lead's note: even after this, no reader below level 4 sees uploaded facts through a share link, because nothing marks a fact for the room yet (W6 Question 7, contract need 5). SL1b and the room rule are the prospect path.

## Second looks (8 Dec, 1:35 AM Istanbul) — second fix rounds NOT started

### W6A (PR 209, W6A-review-2.md)
- Must: fix. A title, a tag, or a `shape` / `what` / `run` value that carries a word (folded tr-TR, 3 letters or more, not a number) found only in a people fact, a level 3 fact or a stored `who` value of the request, and in no clean fact it cites, is dropped. Test: a value citing a clean fact but copying a person's name never reaches `share_card()`.
- Should: `mergeFound` matches a label inside its own group only. The five tests still missing are written (scale test last); the `rounds.ts` test runs both branches.
- Then merge on green; no third look unless the fix rewrites `readClose`.

### SL1a (PR 210, SL1a-review-2.md)
- Must: fix. A record with any `ocr_pages` or any `cut` text counts as "long": stays 3, no call.
- Should 1: check the record's reading state in the read and in the write. Should 2: the 0.7 floor is a constant in code, not config. Should 4: plurals and case endings of the people words (match the stem). Should 5: a file with no passages stays 3, no call.
- Should 3 (`cut_after`): nothing is deployed yet, so the merge time of PR 202 is right; add a line to the deploy notes (G3) that it must not be earlier than the first deploy of the reader with the mask fixes.
- Then merge on green.
