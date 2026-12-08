# H1c. The switch that holds back level 3: the door refuses, `POST privacy` sets it, the company window shows it

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 17 and review fixes 2 and 3; esad's yes of 6 Dec, 3:57 PM). Builder: Sonnet. Size M: access service and its screen. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when all are merged into `origin/main`:** contract PR 3 (`privacyBody` in `packages/contracts/src/api.ts`, `brain.hold_level3` in migration `0026`), A3A (`NewStep.reason`), H1b (`t/H1b-mask-identifiers`: `model.heldBack` and the `held_back` member of `Answer`), and H3b (`t/H3b-brain-card`: `GET /api/brains/:slug` sends `brain.hold_level3`). If one is missing, stop and say so.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H1c-hold-level3 /home/user/wt/H1c origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `design/README.md`, `docs/contracts/events.md` ("Personal data and the model", "Tests every change must keep green"), `docs/contracts/api.md` (Phase 6, "Personal data and the model"; Phase 5 "Rules"), and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rule (events.md, "Hold back level 3")

While `brain.hold_level3` is on, no text of level 3 or more of that Brain goes to a model provider. Every model call states the highest level of the Brain text it carries. **A call that states no level is treated as level 4**, so in a held Brain it is refused like any other; only a call that states a level below 3 is sent. A refused call's step is `skipped` with the reason `held_back`: nothing is sent and no money moves. The switch is read in the same piece of work that builds each request. It does not take back what was sent before. `meaning` is not held back.

**What that means today, and the screen must say it plainly:** no caller states a level yet (that is a later job, see "Not in this task"), so in a held Brain every model call of that Brain is refused. Files are still kept, cut into passages and found by words and by meaning; nothing is read into facts, answered or reported by a model.

## Steps

1. **The door** (`services/access/src/model/index.ts` and `services/access/src/data/money.ts`):
   - `Ask` gains `level?: 1 | 2 | 3 | 4`: "the highest level of the Brain text this call carries; left out, 4".
   - `moneyPlan` (money.ts) also reads the task's Brain's switch in the same statement or piece of work that reads the task: `coalesce(b.hold_level3, false)` from `brain b` joined on `t.brain_id` (a task with no Brain: false). Return it on the plan as `holdLevel3: boolean`. Parameters only.
   - In `askOnce`, right after the `task.state !== "running"` check and before routes, prices and caps: when `plan.holdLevel3` and `(input.level ?? 4) >= 3`, write the held-back step with `heldBack` (from H1b) using the call's target and `error` "held back: this Brain holds level 3 text back", and answer `{ ok: false, why: "held_back", reason, step }`. Nothing is counted, held or sent, no Queue item opens, the task is not stopped. `callPriced` (a web search on serper) states no level, so in a held Brain it is held back too.
   - `services/access/src/work/run.ts`, `tools.ask`: a `held_back` answer is returned to the worker as a failure (it is not a cap: no `StopRun`). Change only what the compiler asks for.
2. **The data** (`services/access/src/data/privacy.ts`, new; registered in `services/access/src/data/index.ts` with your lines only):
   - `setHoldLevel3(tx, brainId, personId, on)`: in `inBrain`, reads the asker's level with `askedAsOf(tx, brainId)` (`data/ask.ts`: level 4 for every signed-in person until wave 5); below 4 answers `"not_allowed"`. Else `update brain set hold_level3 = $2 where id = $1` and `writeAudit(tx, personId, "brain.hold_level3", "brain:<id>", { on })` (only `{ on }`), both in one piece of work, and answers `{ hold_level3 }`. Setting what is already set writes the audit line again and answers the same (api.md says so). Parameters only.
   - `mayHold(level: number): boolean` (level 4 and up), exported for a unit test.
3. **The call** (`services/access/src/routes/privacy.ts`, new, mounted from `routes/api.ts` with one `api.route("/", privacyRoutes(platform, data))` line beside `queueRoutes`, so the same sign-in, same-origin and archive guards apply): `POST /api/brains/:slug/privacy` with `privacyBody` → `200 privacyReply`. `400 bad_request` (body does not parse), `403 not_allowed`, `404` (no Brain, or one the person may not see), `409 brain_archived`. Every reply parsed by its contract shape before it is sent.
4. **The screen** (`apps/hq/src/frame/HoldSwitch.tsx`, new; one line and its import in `apps/hq/src/frame/CompanyWindow.tsx`; the client call in `apps/hq/src/api/client.ts`, your lines only):
   - In the company window, in the "Biz" view only (`view === "our"`, the same rule as "Bizim için"), a section at the foot: heading "Kişisel veri ve model". A switch (a native checkbox with its label, square, tokens only) labelled "3. düzey metni modele gönderme", showing `brain.hold_level3` from `brainQuery(slug)`.
   - Under it, one line that says what is true now: off: "Kapalı: kişisel veriler (kimlik, IBAN, telefon, e-posta, plaka, kart) maskelenerek gönderilir."; on: "Açık: bu Beyinden modele 3. düzey ve üstü metin gitmez. Şimdilik bu, bu Beynin bütün model işlerini durdurur; dosyalar saklanır ve aramada bulunur."
   - Turning it **on** posts at once. Turning it **off** asks once in place (no new window): "Kapatınca 3. düzey metin yeniden modele gidebilir." with the buttons "Kapat" and "Vazgeç".
   - While the post runs the switch is disabled. On `200`, the brain query is refreshed. On `403`: "Bu ayarı yalnızca 4. düzey kişiler değiştirebilir." On `409 brain_archived`: "Arşivdeki bir Beyinde değiştirilemez." Anything else: "Kaydedilemedi. Yeniden deneyin." The switch goes back to what the server holds.
   - No other file under `frame/` changes (other branches edit `BrainBar.tsx`, `Bar.tsx`, `kind.ts`).
5. **Tests**
   - `services/access/test/db/hold-level3.test.ts` (new; its own Brains, Örnek data, the fake provider of `test/support/model.ts`):
     - In a held Brain a call with no `level` is not sent: the fake provider records nothing (no count, no create), one step `skipped` with reason `held_back`, cost 0, `task.held_usd` unchanged, no `spend` item, the task still `running`. (events.md, from this job.)
     - In a held Brain a call with `level: 2` is sent; with `level: 3` it is not. In a Brain that is not held a call with no level is sent.
     - With `hold_level3` on, no provider request holds text of level 3 or more of that Brain (events.md, from this job): plant an Örnek level-3 passage, run a worker turn that would send it, and check the fake provider received nothing.
     - The switch is read per request: turn it on between two calls of one task; the first is sent, the second is held back.
     - A serper search through `callPriced` in a held Brain is held back.
     - `POST privacy`: on and off answer `200` with the new value; one audit line each with `{ on }` only; a bad body `400`; an archived Brain `409 brain_archived`; another Brain's slug the person may not see `404`; a write without the same-origin header `403 cross_site`.
   - `services/access/test/privacy.test.ts` (new, no database): `mayHold(3)` false, `mayHold(4)` true.
   - `apps/hq/src/frame/hold.test.tsx` (new; Vitest and Testing Library, `fetch` mocked with Örnek data parsed through the contract shapes): the section shows in "Biz" and not in "Onlar"; off shows the off line; pressing on posts `{ hold_level3: true }` once and shows the on line after the refresh; pressing off asks first, "Vazgeç" posts nothing, "Kapat" posts `false`; `403` shows its line and the switch goes back; `look.test.ts` still passes.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`. If you need one, stop and report it.
- Call a provider outside `services/access/src/model/`.
- Let any caller state a level in this task. Every caller stays at the default (4) until the later job.
- Write the switch from anywhere but `data/privacy.ts`.
- Write a bare `filter`, `blur` or `shadow` anywhere in `apps/hq/src` (a variable, a comment, a string): Tailwind scans source text and emits CSS that `look.test.ts` refuses. No radius, no shadow, no gradient; `--nw-*` tokens only. Screen words in plain Turkish. Sample names start with "Örnek".
- Build SQL from text. `routes/api.ts`, `data/index.ts` and `api/client.ts` are shared: add only your own lines.

## Not in this task (for the lead)

- **Callers that state their level and leave level 3 text out first** ("the reads that build a request leave such text out first, so a run goes on with what it may send"). The Reader, the Answerer, the Checker, the batch report, the replace pass, research and the Düzeltici each need it. Until that job, a held Brain stops all model work, which is the safe side and what the screen says.

## Checks

- `pnpm --filter @hq/access test`, `pnpm with-db pnpm --filter @hq/access test:db` and `pnpm --filter @hq/app test`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Screenshots: Playwright, `deviceScaleFactor: 1`, `pnpm dev:hq` with `page.route("/api/**")` answering Örnek data through the contract shapes (script outside the repo, never committed), at 1536x730 and 390x844: the company window with the switch off, on, and the off question. Into `/mnt/project-files/hq-build/shots/H1c/` with `LIST.txt`. Look at each yourself.
- Report: one line per file, the checks with what they printed, the shot list, what you did not do, and anything this brief did not expect.
