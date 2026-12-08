# H1b. Mask checked identifiers before every model call, put them back in the answer

Written 6 Dec 2026 for the v1 lead, after contract PR 3 (PR 162, change 18; esad's yes of 6 Dec, 3:57 PM). Builder: Sonnet. Size M, access service only. One pull request; then a fresh reviewer reads only this brief and the diff.

**Start only when all three are merged into `origin/main`:** contract PR 3 (`t/G6-contract-3`: `PII_PLACEHOLDER` in `packages/contracts/src/values.ts`), A3A (`t/A3A-waiting-service`: `NewStep.reason` in `services/access/src/data/money.ts`), and H1a (`t/H1a-card-finder`: `eval/pii/samples.ornek.json`). Check each with `git show origin/main:<path> | grep`. If one is missing, stop and say so. H1c (the switch) waits for this task: you both edit `services/access/src/model/index.ts`.

## Where and how

- `git -C /home/user/newworker-hq fetch origin`, then `git -C /home/user/newworker-hq worktree add -b t/H1b-mask-identifiers /home/user/wt/H1b origin/main`, then `pnpm install --frozen-lockfile` in it. Work only there.
- Never `git stash` (all worktrees share one stash list): commit or copy instead. Commit early, once per step, plain messages that say what changed and why, ending with:
  ```
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016o35dVAdr5VaSqmBsCF456
  ```
- Never push, open a PR or merge. `git fetch` again before you finish; if `origin/main` moved, merge it and say so.
- Read this brief, the repository's `CLAUDE.md`, `docs/contracts/events.md` ("Money", "Personal data and the model", "Tests every change must keep green"), `docs/contracts/data.md` ("Personal data"), the head comment of `services/access/src/model/index.ts`, `services/record/src/record_service/reader/personal.py`, and `/mnt/project-files/hq-build/agent-rules.md`. `/mnt/project-files` is a slow network mount: read by exact path, never search it. Build from this brief alone.

## The rules you build (events.md, "Masking checked identifiers")

1. Every request to a model provider that carries Brain text has its checked identifiers masked: each value of a `PII_KINDS` kind that a finder found and whose check passed. Always on, every Brain. Not a switch.
2. The money wrapper (`services/access/src/model/`, the one door) replaces each value with `[[<kind>-<n>]]` (`piiPlaceholder(kind, n)` from `@hq/contracts`).
3. It puts every placeholder it sent back to its value in the reply, and in every tool call, before any code reads them. A placeholder the call did not send stays as written. A fact whose text still holds a placeholder after the put-back is refused and counted.
4. The values live only in the memory of one call. A `run_step.message` holds the masked request and the reply as it came, never the values.
5. The job `meaning` is not masked (it never leaves our machine; it does not go through `ask`).
6. A web search whose query holds a checked identifier is not sent: its step is `skipped` with the reason `held_back`.

## Steps

1. **The finders in TypeScript** (`services/access/src/model/finders.ts`, new). `findIdentifiers(text: string): { kind: PiiKind; start: number; end: number }[]`: a faithful port of `personal.py`'s `find`: the same six finders, the same patterns and checks, the same order (iban, tc_kimlik, phone, email, plate, card), the earlier kind wins where two mark one place, sorted by start, at most 500. Offsets are JavaScript string indexes (UTF-16 units), because the masking replaces in the same string. Port with care: Python's `\w`, `\s` and `[^\W_]` are Unicode; in a JavaScript regex with the `u` flag write them as `[\p{L}\p{N}_]`, `\s` and `[\p{L}\p{N}]`. Keep every pattern linear (bounded repeats, no nested quantifiers). The header comment says it is a copy of `personal.py` and that `eval/pii/samples.ornek.json` keeps the two equal.
2. **Test the copy** (`services/access/test/finders.test.ts`, new): for every sample of `eval/pii/samples.ornek.json` (read by a path from the test's own place, never the working folder), `findIdentifiers(text)` converted to code-point offsets (`Array.from(text.slice(0, i)).length`) equals the sample's spans. Plus: a text of 200,000 digits and separators returns (linear time; no wall-time bound).
3. **The mask** (`services/access/src/model/mask.ts`, new):
   - `maskRequest(request: ModelRequest): { request: ModelRequest; back: Map<string, string> }`. Works on a deep copy; never changes its input. Masks every string a provider reads as text: `system` (a string or its text blocks), each message's `content` when it is a string, each content block's `text` (type `text`), each `tool_result` block's `content` (a string or text blocks), a `document` block's `source.data` when `source.type` is `text`, and every string inside a `tool_use` block's `input` (a turn we send back). Leave `tools` (our own definitions), `model`, numbers and keys alone.
   - Numbering: per kind, from 1 in each call, in the order values are met; the same value in one call gets the same placeholder. If the request already holds a literal placeholder text (`PII_PLACEHOLDER`, take a copy of the regex before `exec`/`test`: it is global), numbering for that kind skips every `n` written there, so a placeholder in Brain text is never one the wrapper sent and is never put back.
   - More than `PII_PLACEHOLDER_MAX` values of one kind: throw a `MaskFull` error (the wrapper turns it into a held-back step, step 4).
   - `unmaskReply(reply: ModelReply, back): ModelReply`: on a deep copy, replace each placeholder in `back` with its value in every `text` block's `text` and every string inside every `tool_use` block's `input`. Nothing else. A placeholder not in `back` stays as written.
   - The system prompt is masked too. The contract says the card's own instructions are not masked; that holds because they hold no identifier, and a test pins it (step 6). This also covers callers that put Brain text into `system` (`work/answerer.ts`, `work/research-plan.ts`).
4. **The door** (`services/access/src/model/index.ts`, `askOnce`):
   - Mask right where `const request: ModelRequest = { ... }` is built, so the token count and the send both see only the masked request. Keep `back` in a local of this call only.
   - `MaskFull`: write one step with `kind: "note"`, `verb: "skipped"`, `state: "skipped"`, `costUsd: "0"`, `reason: "held_back"`, `error: "held back: too many personal values in one call"`, no message, through `data.writeStep`. Nothing is sent, nothing is held, no Queue item, the task is not stopped. Answer `{ ok: false, why: "held_back", reason, step }`: add this member to `Answer`.
   - The step's `message` (only with `keepMessages`) stays `{ request, reply }` with the **masked** request and the reply **as it came**: build the put-back copy after the step is written, from a copy, so the written object is never changed.
   - Return `{ ok: true, message: unmaskReply(reply, back), ... }`.
   - Add `heldBack(input: { task, target, what })` to what `createModel` returns: writes the same held-back step (reason `held_back`, cost 0, `target` as given) and returns the written step. Step 5 and H1c use it.
   - Update the head comment: one short paragraph "Masking" naming `mask.ts` and the rules above.
5. **A web search with an identifier** (`services/access/src/search/index.ts`): before any engine is tried, if `findIdentifiers(query)` finds anything, write one step with `model.heldBack({ task, target: "a web search held back", what: "A web search" })` (never the query as the target: the value must not be stored) and answer the failure shape the searcher already uses, with `why: "held_back"` (add it to `SearchAnswer`'s failure union). No engine is tried. Callers that switch on `why` must still compile; a held-back search is a plain failure to them.
6. **A fact that still holds a placeholder** (`services/access/src/work/run.ts`, `tools.brain.writeClaims`, beside the existing `claimProblems` check): a claim whose `body`, `short` or `quote` holds a match of `PII_PLACEHOLDER` is refused with the reason `placeholder`, counted in `refused` like the other refusals there. Only these lines in `run.ts`.
7. **Tests** (Vitest; `services/access/test/model-mask.test.ts` new for the pure parts, and `services/access/test/db/model-mask.test.ts` new with the fake provider of `test/support/model.ts` and the helpers of `test/db/model.test.ts`; Örnek data only, every value from the reserved space of the sample file):
   - `maskRequest`: each place listed in step 3 is masked; the same value twice gets one placeholder; two kinds number on their own; a literal `[[email-1]]` already in the text makes the first e-mail `[[email-2]]` and the literal is not in `back`; the input object is unchanged (deep equal to a copy taken before).
   - `unmaskReply`: text and tool input put back; an unknown placeholder stays; the input reply is unchanged.
   - Every worker card's `instructions` in `workers/*.yaml` (read through the same loader the service uses) has no hit from `findIdentifiers`.
   - Through the wrapper, with the fake provider recording what it was sent: a request whose message holds a passage with an IBAN, a T.C. number, an e-mail and a card sends none of the four values (search the recorded request's JSON for each); the token count request holds none either; the reply's placeholders, in text and in a tool call's input, come back as the values; with a card that keeps messages, the written `run_step.message` holds placeholders and no value; with more than 9999 e-mails the call is not sent, one `held_back` step, cost 0, no hold left (`task.held_usd` back to what it was).
   - The rule events.md lists for this job, by its words: "No identifier in a passage's `pii` reaches a provider request; the reply's placeholders are put back before a fact is checked." Plant an Örnek passage whose `pii` spans the record service would write (use the sample file's values), run a call carrying its body, and check both halves.
   - A search whose query holds a phone number tries no engine (the fake fetch and the fake provider record nothing), writes one `held_back` step whose `target` holds no digit of the number, and answers `why: "held_back"`.
   - `writeClaims` refuses a claim with `[[phone-1]]` in its body, counted as `placeholder`.
   - No fixed sleeps; nothing depends on the machine's speed.

## Do not

- Touch `db/migrations`, `docs/contracts`, `packages/contracts`, `db/probes`, `services/record`, or `apps/`. If you need one, stop and report it.
- Call a provider outside `services/access/src/model/`, or name a model outside `config/`.
- Change a cap, a hold, a price or the order of the money checks. Masking adds no money path.
- Log, store or put in a step's `target` or `error` any value the finders found.
- Build SQL from text. This task needs no new SQL.
- In `run.ts` or `search/index.ts`, change anything beyond the lines above. In `services/access/src/data/index.ts` (shared), add nothing unless you must, and then only your own lines.

## Checks

- `pnpm --filter @hq/access test` and `pnpm with-db pnpm --filter @hq/access test:db`, pasted.
- `pnpm check` pasted whole. Locally pgvector 0.6.0 makes two `meaning-index-script` tests fail and stops the check before the leak probes: copy `/mnt/project-files/hq-build/check-db-local.ts` into the worktree's `scripts/` (never commit it), run it, and paste that too. CI is the judge.
- Report: one line per file, the checks with what they printed, what you did not do, and anything this brief did not expect (for example a caller that builds a request outside `ask`).
