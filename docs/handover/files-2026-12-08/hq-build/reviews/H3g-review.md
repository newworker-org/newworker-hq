# H3g review: t/H3g-seen-and-claim (PR 172)

Read: brief H3g, CLAUDE.md, the diff against origin/main, and around it `runner.py` (`_split`, `_write`, `find_duplicate`), `tests_db/db_support.py` (`drop_in_parts`), `keepFinished` in `uploads.ts`, and `apps/hq/src/review/Files.tsx` on main.

## Findings

1. should-fix: `services/record/src/record_service/runner.py` lines 506-508 (the comment before the Brain check in the read path) and 976-977 (the comment at the head of `_write`) still say the hash is checked "against the claim the stored object carries" and "against the object's claim". Step 3 asks for these to be updated. Now the claim is the record's `meta.sha256_claim`, else the object's header. Smallest fix: write "against the claim (`_claim_of`: the record's `meta.sha256_claim`, else the stored object's header)" in both.

No must-fix found.

## The extra points

- The claim is only a claim. `_claim_of` takes the meta key only if it is 64 small hex letters, else the header. Its one use is the comparison in `_split` and `_write` against the hash the record service computes itself. `find_duplicate`, `write_reading` and `write_split` take the computed hash, never the claim, and the claim is never written to `record.sha256`. So a wrong claim gives `hash_mismatch` and the file fails (tested: `sha256` stays empty). A claim equal to another record's hash cannot make this file a duplicate, replace another file or skip reading, because the duplicate check uses the computed hash. A hostile claim can only fail its own file. Holds. The R2 header path stays for records with no key (unit-tested).
- Services: the access service writes `record.meta.sha256_claim` in `keepFinished`, in the same transaction as the record. The record service reads it from the row it already loads. No call between them. Holds.
- `parts.test.ts` "seen lines of a drop ... no old reason": the change from `reason === undefined` to `reason === "seen"` follows the brief's new rule. It still proves what the test is for: the earlier record's `meta.reason` "unreadable" does not leak into the seen lines, their ids are their own, and `filter=problems` stays empty. Honest. The other change (`meta` now holds `sha256_claim: sha(file)` beside `sha256: null`) is the brief's check of the written claim. Honest.

## Not this task's, for the lead

The seen rule at `POST uploads` (unchanged here, and the brief forbids changing it) still trusts the browser's hash to answer "seen" before any byte is sent. A sender can learn whether the Brain holds a file with a known hash, whatever that file's level. Only their own upload is skipped, so no data is lost or replaced. Worth a line in the contract notes if the level of the matching record should matter.

B2bB is merged on main: `Files.tsx` shows `reasonWords("seen")`, "Zaten Beyinde, atlandı.", so the seen line now reads on screen.

merge after fixes
