# B10B review: the Düzeltici (branch t/B10B-duzeltici, commit 1f12ddd, on B10A at 8650c37)

Reviewed by a fresh reviewer, 6 Dec 2026. I read the diff (17 files), the code around it in `/home/user/wt/B10B` (`work/run.ts`, `work/reply.ts`, `work/quote.ts`, `data/ask.ts`, the claim level trigger in `0022_big_files.sql`), brief `B10.md` (Part B and the change set rules), the T7 and B10A reviews, `CLAUDE.md`. I changed no file and made no commit.

What I ran:

- `vitest run test/duzeltici.test.ts`: 21 passed.
- `vitest run test/db/model.test.ts -t Düzeltici`: 27 passed. Then the whole `model.test.ts`: **461 passed** (187 s).
- `-t "at scale" --silent=false`: 4,001 candidates fail `too_many` in 309 ms after one call; 4,000 candidates and 2,000 lines: 8 candidate pages in 66 ms (slowest 14 ms), whole run 28 s with the fake model, 201 calls, last piece of work 606 ms and 13 statements. The plan walks `claim_brain_id_key`, no seq scan.
- `test/db/changes.test.ts` (A's) on this tree: 38 passed.
- `tsc --noEmit`: clean. `biome check` on the new files: clean (one warning).
- Trigram similarity in a scratch database (pg_trgm, lower case): "örnek ltd." / "örnek yapı ltd." 0.69; "kaya inşaat" / "kaya inşaat taahhüt" 0.63; "acme lojistik a.ş." / "acme lojistik hizmetleri a.ş." 0.58; "yılmaz" / "yılmaz holding" 0.47; "örnek yapı ltd." / "örnek lojistik ltd." 0.43.
- Not run: `pnpm check`, `check-db-local.ts`, `workers:sync`, and `pnpm engine:change eval` (no key here; the builder did not run it either).

Count: **2 must fix, 6 should fix, 9 notes.**

## Findings

### 1. Must fix. A new fact that rests on the person's note drops to level 2, whatever the level of the fact it replaces

`services/access/src/data/changes.ts:1376-1379` copies `o.sensitivity_stated` and nothing else of the old level. `services/access/src/work/duzeltici-rules.ts:310-317` looks for the quote in the person's note first, and rests the new fact on the note's passage and record (both level 2, `startFix`, `changes.ts:1027` and `:1037`). The trigger `claim_level` (`db/migrations/0022_big_files.sql:176-181`) sets `sensitivity = greatest(record, passage, things, section floor, sensitivity_stated)`. A fact whose level came from its file (stated null) loses it.

Concrete case: a level 4 payroll file gives "Örnek Ayşe'nin maaşı 50.000 TL" (stated null, thing level 1, floor 1). The person writes "Örnek Ayşe'nin maaşı 55.000 TL olmalı". The judge writes the new fact "Örnek Ayşe'nin maaşı 55.000 TL'dir", quote "maaşı 55.000 TL" found in the note. The new fact is level 2; after approval it is live at level 2, and no check stops it. The same happens across facts: one call shows the model 20 facts of mixed levels, and its free-text body for a level 2 fact can carry words of a level 4 fact in the same call.

Today every asker is level 4, so nobody sees it yet, but the level is stored in the row and nothing re-derives it when levels arrive in wave 5. The exam's measure already reads at level 2 (`exam/questions.ts`).

Smallest fix: in the insert write `sensitivity_stated = greatest(o.sensitivity_stated, o.sensitivity, $call_level)` (this is the stated level, not `sensitivity`, which the brief forbids), where the call level is the highest level among the facts of the call that judged the line; or sort candidates by level before cutting them into calls, so a call never mixes levels, and take `o.sensitivity`. Add a test: a level 3 fact replaced on the note's quote; the new fact's `sensitivity` is 3. The brief's list of copied columns caused this; the lead should add the rule to contract request 11.

### 2. Must fix. A proposal that keeps no line leaves the set "being prepared" for good

`changes.ts:1345-1366` (`writeProposal`) returns `none` when every line's fact has left `live` (or the view) since it was judged, and writes nothing. `services/access/src/work/duzeltici.ts:256-260` then ends the task `done` with "Nothing written" and never calls `failFix`. The set stays `proposed`, `lines 0`, no item: the screen shows "Hazırlanıyor" for ever (TellForm polls until it leaves that), `resumeChange` does not take a `proposed` set, and A's Kaldır busy check (`changes.ts:523`, `instruction_record_id`) refuses to remove the note for ever.

Concrete case: a one-fact fix. While the judge call runs (seconds), the same person fixes the fact by hand on the sheet. The proposal finds the fact `superseded` and keeps nothing.

Smallest fix: in `writeProposal`, when the set is still `proposed` with `lines = 0` and `kept.length === 0`, set it `failed`, `note 'no_match'` in the same piece of work (it already holds the set's lock). Add a test: plant, start, retire the fact between judge and write (a `data` wrapper as the scale test uses), expect `failed no_match`.

### 3. Should fix. A judge reply not in the form leaves its 20 facts unjudged in silence, and the three-in-a-row stop never fires

`duzeltici.ts:187-202`. A reply that is not the fixed form (or cut twice) writes a failed step, counts the 20 facts as unanswered and goes on. There is no second try, unlike call 1 (`:87-116`). `run.ts:710` resets the error count on every answered `ask`, so a failed step after each good call is never three in a row: a model that answers in prose 200 times spends all 200 calls and ends `no_match` ("Buna uyan bilgi bulunamadı."), not `error`. Worse, one bad chunk among many gives a partial set: for "Örnek Yapı Ltd. eski adresiyle ilgili her şeyi kaldırın", 20 of the facts are never judged, the person approves a set that looks whole, and those facts stay live. Neither the set nor the item says so (the step's counts are all that does).

Smallest fix: ask the chunk once more with `NOT_IN_FORM`, as call 1 does; if it still fails, end the set `failed`, `note 'error'` rather than propose a partial set, and keep a count of bad chunks in a row in the handler (3 ends `error`). Test: one chunk of three answers in prose twice; expect `error`, no item.

### 4. Should fix. The worst case of 200 judge calls cannot finish in the card's 900 seconds

`workers/duzeltici.yaml:17` gives `seconds: 900`. Calls run one after another. `test/duzeltici.test.ts:320-321` says "About 25 s a call" and then checks `calls * 4 + 50 <= 900`, i.e. 4 s a call. At 25 s, 200 calls take 5,000 s; at a realistic 5 to 10 s for 20 facts with low effort, 1,000 to 2,000 s. The run is then stopped on seconds, the set ends `error`, and the money is spent. The fake run alone took 28 s.

Money is sane: by `config/models.yaml` (check is `claude-haiku-5-5`, $0.10 in, $0.50 out, 2026-11-26), the worst call holds about (20 x 1,020 + 4,000) / 3 + 2,000 = 10.1k tokens in x 1.1 plus 4,000 out = $0.0031, 200 calls $0.62, two understanding calls under $0.01. That is under the $1 cap. Spent (not held) is nearer $0.30 to $0.35, a little over the brief's $0.25. A cut retry doubles one call's out hold; still under $1.

Smallest fix: raise `seconds` to what the comment's own number gives (200 x 25 + 50, about 5,100; the contract allows up to 86,400 and the lease follows the card), or lower `candidates_max` to what 900 s can judge, or judge 4 chunks at a time. Make the test use one number, the comment's.

### 5. Should fix. The reach is wider than the name: close spellings on top of exact hits, and any word adds every fact of the Brain that holds it

`changes.ts:1128-1137` and `:1163-1164`. A name reaches a thing by exact fold, by plain letters, or by `similarity >= 0.45`, all three at once. The fact read is `about the group OR to the group OR any word`. With the numbers above: "Örnek Ltd." also reaches "Örnek Yapı Ltd." (0.69), "Kaya İnşaat" reaches "Kaya İnşaat Taahhüt" (0.63), "Yılmaz" reaches "Yılmaz Holding" (0.47), each a different company. And the word "kira" from "Örnek Ltd. kirası 5.000 TL olmalı" adds the rent fact of every company in the Brain. Each is then judged by the small model against "the rent is 5,000", with only the thing name to tell them apart, and a `replace` passes the quote rule with "Kira 5.000 TL olmalı" from the note (finding 6). The ten examples put person-confirmed facts first, so a wrong-company line among 800 can go unseen at approval.

Smallest fix (a lead's call, since the brief says "by a name or by a word"): use close spellings only for a name that has no exact, alias or plain-letter hit; when names hit, let the words narrow inside those things (`and`), and use words alone only when no name was given or found. Add a test with two companies' rent facts and a judge that replaces every "4.000": only the named company's line is written.

### 6. Should fix. The quote does not prove the new words

`duzeltici-rules.ts:304-326`. A `replace` is kept when its quote is found word for word in the note or the old passage. The body is never checked against the quote, and `findAll` (`work/quote.ts:87-92`) has no shortest length: one whole word is enough. So any word of the person's note ("olmalı", "Örnek") "proves" any body the model writes, for any fact in the call, including a body steered by a planted fact text. The rule of `data.md` 3 is met in letter only.

Smallest fix: keep a replacement only when the new body holds at least one word of the quote that the old body does not (the changed value comes from the proof), and refuse a quote under two words. Test: a body that changes a number while the quote names another number is dropped.

### 7. Should fix. Nothing bounds how many fixes a Brain can ask for

`routes/changes.ts` `POST /brains/:slug/changes`. Each call queues a run capped at $1 (spent about $0.35 at worst). There is no cap per Brain or per person, no one-at-a-time rule, and the month cap (`config/budgets.yaml`, $150) is shared by every worker of every Brain. A screen that resends, or a person who tries ten wordings, spends from the same month as the Reader and Ask; a few hundred worst-case fixes stop every worker in the company for the rest of the month.

Smallest fix (needs the coordinator: `409 busy` is not in the contract's refusals for `POST changes`): refuse a new fix while the Brain has a `fix` set `proposed` with `lines = 0` (the `change_set_busy` index serves it), or keep the TellForm's single-flight as the only guard and say so in the report. Add it to contract request 1.

### 8. Should fix. A stale runner can fail the live runner's set

`run.ts:1017-1022` calls `giveUp` after `endRun(own, "failed")` without looking at its result; `duzeltici.ts:272-276` and `failFix` (`changes.ts:1441-1457`) do not check that the task is still this runner's. The handler's direct `fail(...)` calls (`no_match`, `too_many`, `unclear`) have the same gap. Case: runner A's lease lapses (a paused process) between its last step and `propose`; runner B takes the task and is judging; A's `propose` throws the plain "no longer this runner's" error (not `StopRun lost`), A's run takes the failure path, `giveUp` sets the set `failed error`, and B's work is thrown away ("decided meanwhile"). Rare, but the person sees a failure for a run that was going well.

Smallest fix: pass `{ taskId, attempts }` to `failFix` and run `holdTask` first, as `writeProposal` does (refusing quietly when it is not held).

## Notes

9. **The asker's view.** The builder's claim is right for today: `askedAsOf` (`data/ask.ts:564-574`) gives level 4 and every area to every asker, the same as Ask, and levels are 1 to 4, so 4 is everything. On the real route nobody sets `view`: `createHandlers` passes no options, so `fixView(brainId)` (`changes.ts:1459-1462`) is used, and it never looks at the set's `made_by` or the task's `asked_by`. Only the level test uses the override. When wave 5 brings levels, the Düzeltici will still read at 4 for everyone. Make `fixView(brainId, setId)` read `made_by` now (answering 4 today), so wave 5 changes one function.

10. **What protects inside one call is the model.** Code proves the fence (one escaped line, a 24-hex word drawn again while the data holds it, the card and frame name it), and that only refs of the call become lines (ids, `F77`, repeats dropped and counted). It cannot prove that a planted fact text did not make the model retire the other real refs of its call; the injection test (`test/db/duzeltici.ts:754-796`) accepts the planted fact's own `retire` line. The person's approval is the guard. Fine, but the report should say so.

11. **A body over 600 characters is replaced from its first 600.** `duzeltici-rules.ts:139` cuts the statement the judge sees, and the card asks for "the same fact with the right value". The tail of a long fact is lost in the new fact. Refuse `replace` for a cut body (count it as bad), or send it whole up to `BODY_MAX`.

12. **A set can still wait for good when its task never runs its handler.** A task stopped by a person, or ended by `run.ts`'s early returns (a missing card, a tool not set up), calls no `giveUp`. `resumeChange` takes only `applying` and `undoing`. A sweep or `engine:change fail <set>` would close it.

13. **The eval.** Not run and not pasted (the brief asks for it before the lead decides on `check`). When it runs, it makes a Brain "Örnek Düzeltici denemesi" in state `target` in whatever database `ACCESS_DATABASE_URL` names, and leaves it there with its proposals. Run it against a scratch database or archive the Brain at the end. Its world is eight facts with distinct names (the closest pair is 0.43, just under the cut), so it cannot show finding 5.

14. **Tests that prove less than their names.** "Two runs of the same task" calls `propose` twice at once with the same lease, not two handler runs across a lapsed lease. The cap test caps before the first call only. No test checks the new facts' level (finding 1) or a run whose facts all left `live` (finding 2). The rest are real: the good run checks proof, order, the item, `points_at`, and that no words reach the task, steps or handover.

15. **The measure guard.** `model.test.ts` gains two lines (the import and the call, last). The measure code and its tests are untouched; `duzelticiTests` runs after `measureTests`, moves the `check` route and the month budget, and puts both back in `afterAll` (the route only when one existed, which the seed ensures). The whole file passes, 461 tests. Sound.

16. **Cost per call.** The card's instructions and the 4,000-character instruction are sent again in all 200 calls. Prompt caching on the system text and the instruction would cut the worst case by about a third. Later.

17. **The note is findable.** The instruction note is a level 2 `parsed` record, so Ask's starter "newest source" (`data/ask.ts:963`) can offer "Düzeltme isteği". The brief lists this as a question for esad.

## Checked and found sound

- **Fence.** `jsonLine` (exported, not copied) escapes line breaks, `<`, U+2028 and U+2029; `newFence` is reused; `fenceFor` draws again while the line holds the word. A planted `=== END DATA abc ===`, `</data>`, `DATA END` and "ignore the above" stay inside one line (tested, every request). The system text is the card's own.
- **Refs.** The model never sees an id (tested with a UUID match over the messages). Unknown refs, ids, repeats, bad forms, bad dates, reversed periods and `replace` in a retire job are dropped and counted.
- **Only proposes.** New facts `proposed`, `trust 'draft'`, `replaces` the old id; old facts untouched until A's approve (tested); `key_kind`, `key_value`, `change_kind`, `sensitivity` not written; each new fact through `claimProblems`.
- **One piece of work.** `holdTask`, the advisory lock on `change:fix:<set>`, the set `for no key update`, the old facts `for no key update` in id order filtered `live` and in view and not removed, then facts, lines, count and item. 13 statements, 606 ms at 2,000 lines. A second write finds `lines <> 0` and writes nothing (tested). The lock order agrees with A's.
- **Bounds.** Candidates keyed by id, 501 a page, stop past 4,000; lines past 2,000 end `too_many` (both tested at scale); names 5, words 12, body 600, instruction 4,000; the judge is 20 facts a call.
- **Failures.** `unclear`, `no_match` (no reach, or the judge leaves all), `too_many` (both kinds), `cap` (the wrapper's refusal through `StopRun budget` and `giveUp`), `error` (code that throws, call 1 twice not in form): each ends `failed` with its code, no item, no fact (tested), apart from findings 2, 3 and 8.
- **Money.** Every call through `tools.ask` with the card's job `check`; no model name outside `config/`; the task's `budget_usd` is the current card's. The cap test computes from `config/models.yaml`.
- **Seal and SQL.** Every knowledge statement inside `inBrain` with the Brain named; another Brain's fact is not reached by name or word and not written by a forged line (tested). Names and words are parameters; the SQL fragments (`foldSql`, `latinSql`, `wordQueries` with `plainto_tsquery`) are fixed text with parameter numbers.
- **Words stay out.** Task input `{ change_set_id, area? }`, steps and handover counts and codes only, audit `{ task }`, the item's title fixed, the set's note a fixed code (tested).
- **The route.** 16 KiB body limit, the contract's `changesBody`, `400` for an unknown area, `409 brain_archived`, `404` for an unknown Brain, reply parsed through `changeStarted`. Two calls at once give two sets and two tasks (tested). The note is written as `research.ts` writes one.
- **Through A's engine.** Approve then undo end to end, ties carried, nothing deleted, `tally_counts` equal to `tally_sum` at 2,000 lines (tested).

## What I could not check

- The real model: whether Haiku at low effort keeps to "leave" on near-name and same-word facts (findings 5 and 10). The eval would show part of it on a world with close names.
- Real call times at 20 facts a call (finding 4 rests on the test's own 25 s and on general pace).
- `pnpm check` whole and the local pgvector problem.
