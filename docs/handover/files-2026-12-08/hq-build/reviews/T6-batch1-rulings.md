# Rulings on T6A-review.md (PR 224) and T6B-review.md (PR 227), 8 Dec 2026, eighth controller
## PR 224: fix both shoulds
- 1: add the test: archive, then the link's unlock and its page answer 404 (a link unlocked before the archive too).
- 2: move the 20 ms pause-limit test to ALONE in vitest.config.ts.
## PR 227: fix 1, 2, 3, 5; 4 accepted
- 1: the paused-worker note check runs at most once a minute (a clock in the loop, as other rounds do), with a test.
- 2: the scale test cleans up after itself in a finally (its 100,000 tasks and 50 paused workers), and so does the archive test.
- 3: no paused note on a task of an archived Brain; test.
- 4: 120 Brains (20 archived) accepted; fix the comment that says 1,000.
- 5: the PR body names the three red tests of the local fast run, or says plainly which are unknown.
