# Hand-over 8: HQ v1, after wave 4. Suggest first, then build on esad's go

Written 6 Dec 2026, 22:30 Istanbul, by the controller of thread "Plan the rest of HQ v1" (wave 4).

## Your first reply: suggestions, then wait for his go

esad, 6 Dec 9:07 PM Istanbul: "next build should start on a fresh thread with best handoff brief to continue the work ... is there a better and faster way for the checks since github is down? we're moving really slow, i dont wanna sacrifice quality for speed either, next agent will start by giving me its best suggestions on the rest of the work".

1. Read sections 1 to 4 below, then `hq-build/board.md` (foot), `hq-build/final-plan-dec06.md`, and the app audit `/mnt/project-files/hq-audit/2026-12-06-app-audit.md`. Read code only where you must to judge.
2. Your first reply, short and plain (he skims): where the build stands in five lines; your best suggestions for the rest of v1 (order of waves with a one-line why each); how you will run checks faster without losing quality (section 3 is my answer; improve on it); the questions only he can answer, each with your pick. End with one decision card asking for the go.
3. Before his go you may only: review and merge PR 173 (section 2), and set up the faster check method (section 3), since that is tooling, not product work.
4. After his go, his standing words apply: helper agents build, this thread coordinates only ("use this thread for coordination not building"), merge your own fresh-reviewed PRs, no approval gate per PR, hand over after about two waves.

**Answer every message of his within the same turn.** In wave 4 I sat inside a 2 hour blocking agent call and missed his message for over an hour. Run long agent jobs in the background (`run_in_background` on the Agent tool) so his messages wake you.

## 0. Rulings of esad in wave 4 (6 Dec)

- 3:57 PM: skip staging for now (internal deploy, he will not pay Neon now). Yes to 50 GB a Brain with a warning at 80% (hard stop with `409 storage_full`, the lead's reading); yes to masking checked identifiers before every model send and a per-Brain switch that holds back level 3; yes to the whole contract wording list (built as contract PR 3, PR 162). Go on the path: wave 4 audit fixes; real model run pulled forward; prospect path; B7, T3, T6; go-live; T2 team window, T4 card editor, T5 Analiz after go-live.
- 5:40 PM: "Merge on local checks for now" while GitHub Actions cannot start. Cause: billing stop on newworker-org ("recent account payments have failed or your spending limit needs to be increased"). He was asked to fix it; not confirmed.
- Still waiting on him: the "removed-file change" (a removed file can be added again: partial unique index `where removed_at is null` plus one line in `services/access/src/data/records.ts` `keepFile`, `on conflict (brain_id, sha256) where removed_at is null do nothing`). The permission check refused that edit twice ("Destructive or Unwanted Actions", "Undermining Oversight"), so it needs his explicit "allow the removed-file change". Do not work around a refusal.
- No staging means the first real model run needs either the live HQ (G3, his deploy of main) or a model key in a local run. Ask him which, with your pick.

## 1. State of main (97153b7)

Merged in wave 4, all fresh-reviewed and fixed, on local checks: 153 B10A change sets and Kaldır; 154 B2bB review page and preflight; 155 B10B Düzeltici; 156 A4B nothing drawn that does nothing; 157 A4A Turkish everywhere, test refuses English; 158 A3A loop runs code-only work without a key and writes a wait note per reason per Brain; 159 A1 Map at scale (grid, 50 a area client cap); 160 A2 clash shows old against new, 10 s "Geri al" hold in the browser; 161 W4 round-cap test timing; 162 G6 contract PR 3 (migrations 0024-0027, 476 probes); 163 Düzeltici card `job: fix`; 164 H1a card finder; 165 A3B frame says what waits and why; 166 A4C upload panel Durdur and pinned action row; 167 H3a Map `per_area` read; 168 H3c queue `other_claim_ids` and true `total`; 169 B10C Yeni sürüm and Yeniden ayır; 170 H0 phase words; 171 H3d fact sheet origin, replaces, personal data marks; 172 H3g duplicate reason `seen`, hash claim in `record.meta.sha256_claim`.

Audit (6 Dec): blockers B1, B2, B3 done. Serious S1-S15 done except S7's removed-file half (waits on him), S10 Git search, S14 wording beyond the marks. Minor and polish mostly open: M1, M4, M5, M10, M11, M14, M15, M16, P1, P3, P4, P5, P6.

## 2. Open work

- **PR 173 H3e** paged sheets, built on top of H3d, not reviewed. Its builder saw one DB failure: `test/db/duzeltici.ts:1168` (a plan test expecting `claim_brain_id_key|claim_brain`), likely moved by the 0025 indexes; check it on main first. Review with `hq-build/agent-prompts/reviewer-common.md`, fix, merge.
- **Main's full check, unexplained failures.** The last train's full run on 97153b7 failed 11 access DB tests; 2 are the known local pgvector ones (`meaning-index-script`). Of the other 9, `model.test` and `loop-wait.test` passed alone; `queue.test` and `review.test` scale tests were not re-run alone on main; three A2 budget tests in `model.test` failed in 100 to 240 ms, which is not a timeout. Investigate those first, on a database of their own (section 3), and read the assertion before calling anything load.
- **Briefs ready, not built** (`hq-build/briefs/`; each says what it waits for):
  - H1b mask identifiers before every model call (needs H1a: merged, A3A: merged).
  - H1c the level 3 switch: door refuses, `POST privacy`, company window (needs H1b, H3b).
  - H2 storage 50 GB, warning at 80%, Ekle panel words.
  - H3b Brain card `holes` and `hold_level3`, Beyinler boşluk (needs H3a: merged).
  - H3f teams `running` and `queued`, the rail's "N çalışıyor · M sırada" (needs A3B, A4B: merged).
  - A3 Part C, the upload waiting words in the Ekle panel and review (needs A3B: merged).
  - B10 Part D, the screen for change sets, Kaldır, approve, undo and the Düzeltici's entry points. The audit's S8: these services still have no screen. Highest value of the open briefs.
- Then the path he approved: first real model run (B9 our documents and exam; P1 speed on P0 archives) on the live HQ or locally with a key; W5, B6, W6, S4, S2, S3, W7; B7, T3, T6; L1 to L3.
- Logged for later (not briefed): two zod schemas for the Map reply (`map/types.ts` and the contract); `POST uploads` takes the browser's hash, so a sender learns whether a Brain holds a file whatever their level; the Map's "their" view tie count is a sum of listed ties; a parts upload whose old file stopped being replaceable is kept as an ordinary file with no word to the person (B10D should say it); old open PRs 125 and 126 (design era) still open.

## 3. Faster checks without GitHub (my answer to esad; improve it)

Wave 4's slowness was not the tests. All agents shared one database on port 54329, so DB tests timed out under load, agents re-ran things alone to tell load from faults, and each merge ran the full suite in series: 9 PRs took 2 hours.
1. Ask esad to fix GitHub billing. Then CI is the judge again, runs in parallel, and costs no time here.
2. One database per agent: `createdb -T` from a migrated, seeded template (seconds), name it per worktree, and point the agent's env at it (see `scripts/db-local.sh` and `pnpm with-db`). No shared load, no false failures.
3. Batch merges: merge 4 or 5 reviewed PRs into one integration branch, run the full check once on its own database, then merge them all; bisect only on failure.
4. Per PR, run only affected tests (vitest `--changed origin/main` or `related`, plus DB files touched); full suite once per batch.
5. Run long agent jobs in the background so the thread answers esad.

## 4. How the work ran (keep)

- Loop: brief writer (Opus) → builder (Sonnet, own worktree `/home/user/wt/<id>`) → fresh reviewer (Opus, only brief and diff) → lead rules each finding → fixer (Sonnet) → merge train (Sonnet). Prompts: `hq-build/agent-prompts/builder-common.md`, `reviewer-common.md`, `fixer-common.md`; the merge log `train-log-dec06.txt`. Every review found real faults again (blind hold put-back, a level drop on resort, a moved unreviewed fact going live, a card finder that missed cards beside dates, a count taken off twice).
- Brief writers wrote "never push" and a Sonnet trailer into briefs; builders followed the common file. Fix the brief template or the common file so they agree.
- Fresh container: `sudo apt-get update && sudo apt-get install -y postgresql-16-pgvector`, `scripts/db-local.sh start`, `create extension if not exists vector` in `template1` and `hq` (postgres/postgres, port 54329), `pnpm install`, `pnpm db:migrate`, `db:seed`, `db:logins`. Local pgvector lacks `halfvec`, so the two `meaning-index-script` tests always fail locally.
- Tailwind: a bare `filter`, `blur` or `shadow` in `apps/hq/src` emits CSS that `look.test.ts` refuses. `look.test.ts` also pins line numbers of some files: set the pin to where the thing really is.
- Never `git stash`; never work around a permission refusal; `pkill` is refused here.
