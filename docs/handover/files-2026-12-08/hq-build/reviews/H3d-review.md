# H3d review: t/H3d-fact-sheet (PR 171)

Read: brief H3d, CLAUDE.md, design/README.md, the diff against origin/main, and around it `sheets.ts` (CLAIM_SEEN, PASSAGE_SEEN, thingSeen), `packages/contracts` (piiSpan, claimSheet, recordSheet), `docs/contracts/data.md` ("Personal data"), and the record service's passage writer (spans are offsets into the passage `body`).

## Findings

1. should-fix: `apps/hq/src/sheets/FactSheet.tsx` (the `claim.replaced_by` button) with `words.ts` `replacedBy`. The whole line "Bu bilgi düzeltildi. Yeni hâli" is one underlined button, so the link reads as two sentences and a screen reader names the button with both. It should be a statement and a link: "Bu bilgi düzeltildi." as plain text, "Yeni hâli" as the button, the same form as "Önceki hâli". Smallest fix: split the word into `replaced: "Bu bilgi düzeltildi."` and `newer: "Yeni hâli"`, render the first in a `<span>` and the second as the button; change the one test that finds the button by its name.

No must-fix found.

## The extra points

- Personal data to a lower level: spans travel only with a passage that passed `PASSAGE_SEEN` (passage level, record level and areas). A passage with a span is level 3 or more in the database, so below level 3 neither its text nor its offsets are sent. On the source sheet the run limit, the page join and the shift are computed only over passages the asker may see, so the offsets of a hidden passage never shift a visible one (no length of hidden text leaks through the offsets). `pii` is left out when empty. Holds.
- Code points: `recordSheet` shifts by `Array.from(body).length` plus 2 for `"\n\n"`; `markSpans` slices `Array.from(text)`. Both count code points as Python does. Emoji: tested on both sides (the DB test puts one in the first passage and checks the shifted slice reads the phone number; a code-unit shift would fail it). Turkish letters (ç, ğ, ı, İ, ö, ş, ü, â) are one code point each in NFC, so they do not move a mark. Combined characters (a base plus U+0308) count as two code points in both Python and JS, so offsets agree; nothing between the record service and the screen normalises the text. The `Marked` keys count code units, but they are only React keys. Holds.
- Links: `replaces`, `replaced_by` and `about` are each read with `brain_id = $1` and the asker's level and areas (`CLAIM_SEEN`, `thingSeen`, including person kinds only from level 3). An id the asker may not open is sent as null. Tests cover above-level for both claim links and another area for `about`. Holds. The screen falls back to the `replaces` prop only right after the asker's own fix, when they have just seen the old fact.
- Test helper span: the old `[{"kind":"name"}]` had no offsets and `name` is not one of `PII_KINDS`, so it would fail `piiSpan` now that the sheets send `pii`. A phone span is a real kind, and the comment ("a number inside it") matches data.md, where a name alone is never personal data. Honest. Its offsets 0 to 5 mark the first five letters of whatever body the helper got, which is fine for a fixture that only needs the level to lift.
- "eskisi" to "Önceki hâli": honest (same link, same target; the old test now finds it by the new name and still checks that it opens the old fact). It reads better: a capitalised two-word link that says what opens, and it pairs with "Yeni hâli". Only the newer line reads awkwardly (finding 1).

## Checked and fine

`origin` drives "Elle düzeltildi" on a fresh read; marks are a `<mark>` on grey-2 with a grey-5 underline (tokens only, no yellow); the level line appears once on the source sheet and only when a span is present; no screen text says gizli or maskel (tested); all SQL takes parameters; no contract, migration or record-service file touched; `thingSheet`, `replaceClaim` and the passage limits are unchanged.

merge after fixes
