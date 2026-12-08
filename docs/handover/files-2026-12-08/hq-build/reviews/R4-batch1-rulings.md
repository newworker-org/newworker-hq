# Rulings on R4A-review.md (PR 215) and R4D-review.md (PR 216), 8 Dec 2026, sixth controller

## PR 215 (lane A): fix all eight should-fixes
- Padding: a kept part's numbers and names must be held by at least one own or given fact; a namesake fact beside an unrelated file fact does not carry its numbers. Reword the request line so it does not nudge padding.
- Earlier closes: every close re-checks the found fields, title and tags already on the card by the same guard and drops (with reason) what now fails. `ours` and `confirmed` are never touched.
- Shared platforms: for a given address on a shared host (a short list in config with its comment: linkedin.com, instagram.com, facebook.com, x.com, twitter.com, youtube.com, google sites and maps), match host and the given path prefix, not the host alone.
- A source missing from the lookup is unconfirmed, never own.
- Find the web label by its config key, not a substring; read the one config the service already loads.
- A crawl fact a person confirmed counts as given.
- The pack: picked only from facts that pass the same guard.
- Tests for each lookalike case and each path above.

## PR 216 (lane D)
- Must: the sentence end must not fire on Turkish abbreviations (A.Ş., Ltd., Şti., vb., Dr., No., Tel., Sn.), on ordinals or numbers (a dot after a digit and before a space and a lower-case letter or a digit, "1.250", "3. çeyrek"), or on a dot at the cut point that is followed by a digit. Test each with a long body that reaches the case.
- Changes.tsx: allowed for this one line: the line may wrap to two lines (line clamp of 2), not one.
- Fix the two stale comments.
