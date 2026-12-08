# Rulings on S4B-review.md (PR 219) and S4C-review.md (PR 220), 8 Dec 2026, seventh controller

## PR 219 (S4B): merge as it is
- Should 1 (the stored-secret test too weak) and should 2 (double press, retry) go to S4D's brief: S4D disables the button while a call runs, never retries the two POSTs, and strengthens the test (the bare code, the token and the token's hash appear in no log, audit or step row).

## PR 220 (S4C): fix the must and shoulds 1 to 3
- Must: every path under /p/ that is not exactly /p/<token> answers the guest's own 404 (Turkish, plain), with the guest headers and the CSP of the prospect's page; never the HQ's index.html. The "not built" answer too. Test each: /p/<token>/x, /p/<token>/, /p/, /p/../, a not-built share.html.
- Should 1: a code of the wrong length shows "Kod yanlış." (no call is sent for a code that is not six digits).
- Should 2: the ship test covers every chunk share.html loads, lazy ones too.
- Should 3: the markup-in-a-name test draws the name and asserts it is shown as text.
- Should 4 (screenshots, phone): dropped, esad's ruling of 7 Dec (no picture tour, PC only).
