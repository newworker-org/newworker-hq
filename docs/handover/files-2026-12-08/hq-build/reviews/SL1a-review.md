# Review: PR 210, `t/SL1a-file-level` (SL1a, the Sorter decides an uploaded file's level)

Reviewed 7 Dec 2026 against brief SL1 (part SL1a), `docs/contracts/data.md` "Levels", `intake.md` "Sorting", and migrations 0002, 0006, 0012 and 0022 on the branch. Read only, nothing run.

## The asked questions, answered from the code

**(a) Does the contract let `model` lower an uploaded file?** Yes. `data.md`, "Levels", Record row: "A file that came from outside (`origin` is `upload`, `share_link` or `import`) is 3 or more until it is sorted, which means until `sorted_by` says who sorted it: `rule`, `model` or `hand`." The database holds only that: `record_unsorted_is_personal` (0002:109) refuses below 3 while `sorted_by` is null, and `record_sorted_by` allows `model`. But `intake.md` lines 79 to 81 still describe a different flow: the Sorter runs before the Reader, and an unsure file waits as `needs_you` with a `sort` item. The PR differs on both, as the brief chose (finding 6).

**(b) Every way a file ends below 3.** There is one: `levelFile` → `decideFileLevel` → `data.fileLevel.write`. It needs all of these: no rule fired; the Brain is not held; the call answered; `readFileLevelReply` accepted strict JSON with `level` exactly 2, 3 or 4 and `sure` from 0 to 1 (zod `.strict()`, literal union); `sure >= sure_min` (0.7, config check `gt(0)`); not a dry run; and the row is still `origin = 'upload'`, `sorted_by is null`, `removed_at is null` under the lock (data/file-level.ts:100). A reply of level 1 cannot parse. A cut, failed, empty or refused call, or an unusable reply, writes nothing. A rule writes 3. Only code stops level 1: the database would accept `sensitivity = 1, sorted_by = 'model'`. Adding a check for that is a contract change, so it goes to the coordinator and is not a finding against this PR.

**(c) Personal data stays at 3, and the database enforces it.** `record_level_changed` (0002:400, line 406) updates the record's passages. `passage_inherit` (0022:136, line 146: `new.sensitivity := case when spans then greatest(of_level, 3) else of_level end`) keeps a passage with a span at 3. `passage_level_changed` (0022:187, trigger at 199) and 0002:407 run `claim_level` again. `claim_level` (0022:154, `greatest(... from_passage, from_things, section_floor ...)` around line 178) keeps a fact at the highest of its record, its passage, its things (a person is 3) and its area's floor (People is 3). A fact has one `record_id` and one `passage_id`, and no constraint makes them the same file. If they differ, the fact takes the higher of the two levels, and when the passage's file moves, `passage_level_changed` moves the fact. That is correct. Not new, but found: a `rests_on` tie carries no level. A fact with no record (level 2, "our own thinking") that rests on a level 3 fact stays 2. This PR does not change that.

**(d) Personal data the mask did not find.** This is where the PR is weakest. See findings 1, 2 and 4.

**(e) Prompt injection.** The fence is sound. The block is `JSON.stringify`, so a newline or quote in the file cannot forge the END line. `<` is escaped and the fence word is random. Where the rules pass, a planted line can lower at most that one file, to 2 and never 1. It cannot move marked passages, person facts, People facts, hand-sorted files or other files. The text often comes from outsiders: a CV, a supplier's PDF, a mail. So what bounds the harm is exactly the rules and the first-page limit, which findings 1 and 2 show are too loose.

**(f) A held Brain.** `readForLevel` reads `hold_level3`. When it is on, `levelFile` writes a `skipped`/`held_back` note and makes no call (file-level.ts, `if (file.held)`). The call also states `level: 3`, so the wrapper would refuse it anyway, which covers a hold switched on mid-run. A rule outcome still writes `sorted_by = 'rule'` at 3 in a held Brain. `events.md` allows that ("labelled by the rules"), and it only keeps the file at 3. Correct.

**(g) Money.** One call through `askForText` → `tools.ask`, job `sort`, with no model name in code. A cut asks once more with double the tokens, so at most 2 calls a task. If a lease lapses before the note step, the call is asked again, bounded by the task's tries and its 0.5 USD budget. An unsorted file is asked again only on a new `claims.checked`, which comes once for each Checker run of that record. Bounded. No finding.

**(h) Facts already written at 3.**
- They follow at once, in the same statement, through the triggers above. `record_seen` follows too (0012 claim triggers), and so do answers (`claim_level_moves_answers`, 0006:265).
- Frozen reports keep their higher level, because only a rise is allowed. Section summaries are not worked out again when a claim changes. Both errors are on the safe side.
- Share links read nothing new, because they also need `seen_by = 'room'`, which no code writes. Today every signed-in person is level 4. So nothing changes under any reader today: the risk is the stored levels that wave 5 readers will meet.
- Note: `record.summary` takes "its record's level" (`data.md`). Nothing writes it yet. When its writer lands, a one-line summary drawn from level 3 facts will drop to 2 with its file.

**(i) Level 4.** The model may write 4 with `sorted_by = 'model'`. Nothing asks again, and until SL1b no person can change it. Today that is harmless, because everyone is 4. In wave 5 a wrong or planted "secret" silently hides a file from staff at level 3 (finding 5).

## Findings

1. **must-fix**: `services/access/src/work/file-level.ts` (`levelFile`, the prompt) and `services/access/src/data/file-level.ts:17` (`FIRST_PASSAGES = 40`, `first_chars` 4,000).
   - **What happens:** the model sees at most the first 4,000 characters, but its answer sets the level of the whole file, up to the 20,000 passages of the scale test. A 120-page operations manual with clean first pages and a staff table on page 80 goes to 2 in full.
   - **Why the backstops do not hold:** the finder marks only `tc_kimlik`, `iban`, `phone`, `email`, `plate` and `card`. It never marks names, addresses, pay or health. The other backstop is `record_seen`, which hides every passage of a file while any one of its facts is 3. But the Reader is told to write no private details (`data.md` rule 6) and often makes no person thing. Then every fact of the file is 2, and the whole text, private parts included, is shown to a level 2 reader.
   - **What should happen:** the model judges the file it lowers.
   - **Smallest fix:** send a sample spread through the file, not only its head. For example, the first page plus 8 passages at even steps of `passage_record_order`, each cut to 400 characters, in one bounded query on the same index. Name it in the instructions ("parts from across the file"). Add one DB test: a file whose page 1 is clean and whose late passage holds a name and a pay figure, with no span and no person thing, must not end with that passage readable at level 2. If the sample is not wanted, write nothing (keep 3, unsorted, with a note) for a file whose text is longer than what was sent.

2. **must-fix**: `config/sorter.yaml` `pii_share_keep: 0.2` and `ruleKeeps` in `services/access/src/work/file-level.ts`.
   - **What happens:** 20% is too loose.
     - The `cv` rule never fires: an upload's `doc_kind` is only `transcript` or null (`data/uploads.ts:205`, `routes/api.ts:430`), so it is dead code.
     - That leaves a CV named after its owner ("Örnek Mehmet.pdf") to the 20% rule. With one contact passage out of 6 it scores 17%. So it goes to the model, and the model reads text the applicant wrote.
     - A 100-passage file with a phone list on 10 passages scores 10%.
   - **Why "any" is right:** a marked passage is proof that the file holds people. The name, the role and the pay usually stand in the passage beside the phone number, unmarked, and they go to 2. The phone passage stays 3.
   - **What should happen:** until a person can correct the level (SL1b), any marked passage keeps the file at 3 by rule. The cost is a clean price list with one sales phone number staying 3. That error is on the safe side, and SL1b fixes it.
   - **Smallest fix:** keep 3 when `piiPassages >= 1`. Either set `pii_share_keep` to a count of 1 or add `pii_passages_keep: 1` beside it. Make the unit test "at the limit" assert one marked passage in 100.

3. **should-fix**: `services/access/src/work/sorter-config.ts` (`wordsOf`) and `config/sorter.yaml` `people_words`.
   - **What happens:**
     - A word glued to digits is one token: "Bordro2026.xlsx", "CV2025.pdf" and "maas2026" are not matched. Turkish file names are often written like that.
     - The list also misses common Turkish personnel words: `ozluk` (özlük dosyası), `sicil`, `sgk`, `performans`, `mulakat`, `disiplin`, `zimmet`, `musteri listesi`.
   - **Smallest fix:** in `wordsOf`, also split where a letter meets a digit (`/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u` before the split). Add the words. Add a unit case for "Bordro2026.xlsx".

4. **should-fix**: `services/access/src/data/file-level.ts` (`readForLevel`).
   - **What happens:** the share of marked passages, and so the rule, is read from whatever `passage.pii` was stored when the passages were cut. A drop parsed before the finder fixes (H1d, SW4; plates without a space are still a known gap) but whose Reader and Checker run after this merges is levelled on old spans. A drop waiting behind a `spend` item in Bekleyen is one example. The brief scoped out files "already read", but such files will be read later and so reach the Sorter.
   - **What should happen:** only files whose passages were cut by the current finders are lowered.
   - **Smallest fix:** keep 3 with a note (`kept 3: cut before the finders`) for a record made before a date in `config/sorter.yaml` (`file_level.cut_after`, set to this deploy). Or re-scan, which is the record service's job and a later task.

5. **should-fix**: `services/access/src/work/file-level.ts` (`decideFileLevel`, level 4).
   - **What happens:** a model's 4 is written for good, and no route exists to change it. In wave 5 a planted "this is secret" or a wrong guess hides a file's facts from staff at level 3, and nobody can see why.
   - **What should happen:** either SL1b lands before any reader below 4 exists, or until then the model writes only 2 or 3, and a 4 answer becomes "kept 3, unsorted" with a note.
   - **Smallest fix:** tell the lead to make SL1b a gate for wave 5. If that cannot be promised, treat a level 4 answer as a note in `decideFileLevel`, and change one test.

6. **should-fix (coordinator, not the builder)**: `docs/contracts/intake.md` lines 11, 79 to 81 and `worker.md` line 90.
   - **What happens:** the contract still says the file's level is decided before the Reader, and that an unsure file waits as `needs_you` with a `sort` item. The PR does neither, as the brief chose.
   - **Smallest fix:** land the brief's "Contract needs 1" wording with or before this merge, so the contract and the code agree.

What I checked and found sound:
- Seal: `inBrain` is used on every statement, with parameters only.
- The write runs as one `workAgain` piece of work at the default isolation level.
- A hand level is never touched.
- Dry run writes nothing.
- Steps hold no Brain words.
- No contract files are touched and no existing test is changed. The only edit to an existing test setup is one line added to `OWN_DATABASE`, which is honest.
- The scale test asserts index plans with `enable_seqscan = off`. That shows an index can serve the query, not that the planner will choose it. Enough at this size.

Closing line: do not merge: the model lowers a whole file from its first 4,000 characters, and a file with personal data below 20% of its passages can go to 2 (findings 1 and 2). With those two fixed, merge after fixes. Even then, do not let any reader below level 4 see these levels before SL1b lets a person see and correct them.
