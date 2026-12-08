# HQ v1: the contract changes (version 2, APPROVED)

**Approved by esad, 5 Dec 2026, 7:39 PM Istanbul:** "rest is good with your picks, start the process", in answer to the lead's message asking for "one 'yes to your picks' ... together with the go on the plan and the contracts". The area names below are the lead's picks he approved. Written 5 Dec 2026. The repo's rule holds: `db/migrations`, `docs/contracts` and `packages/contracts` change only with his written yes for that exact change. After the yes, one PR (task G1 on the board) writes all of it: three migrations, the contract pages (`data.md`, `api.md`, `intake.md`, `worker.md`, `events.md`), the shared types, and a seal probe for every new sealed table. Nothing else.

Checked against `newworker-org/newworker-hq` main at `cbdf445` (4 Dec 2026). Version 2 fixes six faults that an independent review found in version 1 (listed at the end).

**Already there, no change needed:** `task` (the queue, parent tasks, budgets, dry runs), `run_step` (every step with its cost), named runs with a cap over many tasks (`config/runs.yaml`), `worker_card` versions (`waiting`, `current`), `worker_switch` (pause), `queue_item` (kinds `sort`, `proposal`, `approve`, `spend`, `correction`), `record` (kinds `web`, `file`, `note`, `meeting`; origins `crawl`, `lookup`, `upload`, `typed`), the meeting kinds of bilgi (`need`, `ask`, `promise`, `objection`, `decision`), the exam tables, `share_link` and `share_open`, `brain.phase` and `brain.card`, the budgets `run:light` 3, `run:standard` 12 and `run:deep` 40 dollars.

---

## C1. Areas, groups and things (migration 0016)

**The rule:** three layers, each with one owner.

| Layer | What it is | Same for every company? | Decided by |
|---|---|---|---|
| Area | The Map's colour and who may see it | Yes, a fixed set per kind of Brain | This contract |
| Group | A kind of thing: Projeler, Makineler, Hatlar, Fonlar | No | Types: core, sector pack, the company's own |
| Thing (subgroup) | One project, one machine, one line | No | The Brain, as it finds them |

**Areas of a company Brain (names approved 5 Dec 2026).** No row moves: every area keeps its letter, because the letter is stored in questions, share links, answers and frozen exam questions. Two areas are added, three are renamed, and the two sales areas become ours only. Six colours (the six data tones of `design/README.md`) and two grey areas only we see:

| Code | Area on screen | Holds | Floor | Change |
|---|---|---|---|---|
| I | Kimlik | legal entity, owners, history, offices, size | 1 | name |
| B | Pazar | products, services, customers, markets, competitors | 1 | name |
| D | Operasyon | projects, sites, machines, lines, systems, data | 1 | name |
| N | Ağ | partners, suppliers, funders, authorities | 1 | new |
| P | İnsanlar | people and roles | 3, never shared | none |
| Y | Para ve kurallar | money, contracts, approvals, licences, policies | 1 | new |
| H | Sorunlar (ours only) | their pain as we read it | 1 | becomes `us_only` |
| F | Uygunluk (ours only) | fit, our notes | 1 | becomes `us_only` |

Making H and F ours-only only tightens what a share link reads (a link that lists them already loses them). New areas N and Y are inserted before anything can use them. Our own Brain keeps its seven areas. New research questions for N and Y get codes N1, Y1 and on, because a question's area is its first letter (`scripts/lib/config.ts`).

**Groups are types, kept in two tables:**
- `thing_type` (not sealed, seeded from `config/types/core.yaml` and `config/types/packs/<pack>.yaml`, read only for the services): `pack` (`core` or a sector), `key`, `label`, `plural`, `area`, `base` (one of today's thing kinds). Example: pack `ulasim` adds `hat` (Hat, area D, base `project`), `arac` (Araç, D, `system`), `onay` (Onay, Y, `topic`).
- `brain_type` (sealed): a company's own types, same columns plus `state` (`proposed`, `approved`, `retired`), `proposed_by`, `approved_by`, `examples uuid[]`. A proposal is a `queue_item` of kind `proposal`; a person approves. Nothing is deleted.
- `brain.pack text`: the sector pack, set by research from the card (null for our own Brain).
- `thing.type_key text`: a trigger finds the type (the Brain's own first, then its pack, then core) and **sets** `thing.section_code` to the type's area and `thing.kind` to its base. So a person-type thing is `role` and level 3 by rule 6, and an area can never disagree with its type. A type's area and base never change once rows use it (the trigger refuses it).
- When a second company needs a company-own type, a person moves it into the pack file by a PR.

Screen limits (not contract): at most 8 groups per Brain, most bilgi first, the rest under "Diğer"; a group shows once it has 3 things.

## C2. Upload from the screen

| Call | Success | Refusals |
|---|---|---|
| `POST /api/brains/:slug/files` one file per call, multipart, with `batch_id` (made by the screen), the folder path and the file's `lastModified` | `201 { id, state }`, or `200 { skipped: "seen" }` for a file already in the Brain | `400 bad_request`, `413 too_large` (over 50 MB), `404` |
| `GET /api/brains/:slug/files?batch=<id>` | `200 { files: { id, name, state, doc_kind, claims, needs_you }[] }`. Screen: Geldi, Okundu, Ayrıldı, Anlaşıldı | `404` |

One file per call keeps each request small for the Worker; a drop of 500 files is 500 calls with one `batch_id`. `lastModified` feeds `record.file_date` (intake.md). The Sorter (`workers/sorter.yaml`, job `sort`) labels; a file it is unsure of waits as `needs_you` with a `sort` item in Bekleyen.

## C3. The sheets behind a dot, and the fix by hand

| Call | Returns |
|---|---|
| `GET /api/brains/:slug/things/:id` | the thing (name, type, area), its live bilgi by kind, its ties, the open questions of its area, its latest report |
| `GET /api/brains/:slug/claims/:id` | the bilgi, its trust, when it was true, its passage and the text around it, its source, the Checker's verdict, marks |
| `GET /api/brains/:slug/records/:id` | the source: title, address or path, date, kind, state, bilgi resting on it, its text in pages |
| `POST /api/brains/:slug/claims/:id/replace` with `{ body, short?, true_from?, true_to? }` | `201 { claim }`: a new claim, `origin = hand`, that `replaces` the old one, which becomes `superseded` |

## C4. Reports at three levels (migration 0017)

Two new sealed tables, built like `answer` and `answer_fact` (0006, 0010), so the level is the database's work and follows every later change:

- `report`: `id, brain_id, scope (brain | group | thing), scope_key, edition, room (bool), body jsonb, sensitivity (worked out), frozen, written_by, written_at`. `body` is one form: `{ lead, notable[], people[], changed[], gaps[], next[] }`, each line `{ text, claims: uuid[] }`.
- `report_claim`: `report_id, brain_id, claim_id, used (bool)`, with same-Brain keys. Every claim the writer **saw** is a row, not only those it cited. The report's level is the highest of all of them and their areas' floors, recomputed when any of them changes level or state.
- Code drops a line with no claim before writing. Once `frozen`, the database refuses any change to `body` and to its `report_claim` rows.
- Written by the `reporter` worker (job `report`, a new route). Rewritten when 20 new live bilgi land in its scope, or on a person's ask. Every rewrite is a new edition; old ones stay. `section_summary` stays unused.

**The prospect's edition (`room = true`).** A share link never reads an ordinary report. After the first research round, `research-close` writes a separate edition of scope `brain` **only from claims a share link may already read**: level 2 or lower, `live`, `checked` or `confirmed`, `seen_by = 'room'`, in an area that is not ours-only and not People. It has no `people` line. A person approves it in Bekleyen, and only then is it frozen and shareable.

Reads: `GET /api/brains/:slug/reports?scope=&key=` (latest edition and the list of editions).

## C5. Research rounds

A round is a parent `task` of kind `research` for the worker `research-plan`, inside a **named run** `research:<task id>` whose cap is the depth's budget, so every task of the round counts against one cap. `input`:

```json
{ "depth": "light | standard | deep", "note_record_id": "<uuid or null>", "make_deck": false }
```

The optional instructions are a `record` (kind `note`, origin `typed`), named by id (inputs hold ids only). The optional card fields go into `brain.card` as `ours` (Bizden) before the round starts. `make_deck` is allowed with `standard` or `deep` only.

| Depth | Screen | Questions in a round | Cap |
|---|---|---|---|
| light | Hafif | 6 | 3 dollars |
| standard | Standart | 14 | 12 dollars |
| deep | Derin | 24 | 40 dollars |

**Who does what, inside today's split of the two services:**
- **Search runs in the access service**, through the money wrapper like a model call (a priced tool, a `found` step with the provider's price, inside the caps). Each result list is kept as a `record` (kind `web`, origin `lookup`): the query is its title, the results its text. So every search made is on file.
- **For each address to read**, the access service writes a placeholder `record` (kind `web`, origin `crawl`, `url` set, state `received`) and a `fetcher` task whose input is that record's id. The record service fetches into it (the `fetcher` worker the database already allows), obeys `robots.txt`, paces each site, never signs in, never reads LinkedIn or Instagram, and flags text that addresses an AI. Parsing and the Reader follow as for any file.
- **What a later round knows:** open questions are the Brain's holes and its `gap` claims; pages read or tried are its `web` records with their address, state and `fetched_at`; searches made are its `lookup` records. No new table.
- **Holes close:** the `research-plan` task names the question codes of the round; the Reader writes `claim.question_code` when a fact answers one of them. A test holds that a hole closes.

Calls: `POST /api/brains/:slug/research` with `{ depth, note?, card?, make_deck? }` answers `202 { task_id }`. `GET /api/brains/:slug/research` lists the rounds: depth, state, questions answered of asked, pages read, new bilgi, gaps left.

Workers (cards, listed so the yes is informed): `research-plan` (job `plan`), `fetcher` (record service), `reader`, `checker`, `matcher` (built), `research-close` (job `plan`: fills the card, picks the pack, proposes groups, asks `reporter` for the first edition and the prospect's edition), `deck` when ticked.

## C6. Teams and their window (migration 0018)

A team is a config file, `config/teams.yaml`: `key`, `mark` (two letters), `name`, its cards in flow order, edges (`next`, `loop` with its limit, `branch`, `gate`), `starts_on`. It changes by PR; its cards change by version, as today.

New sealed table `team_message`: `id, brain_id (required), team, person_id (null when the team speaks), body, task_id, created_at`. Our house teams use our own Brain's id, so the seal holds as for every other table. A person's message asks about the team's work or starts a task after a confirm that shows the depth.

| Call | Returns or does |
|---|---|
| `GET /api/teams` | the teams: working now, waiting for a person, stopped |
| `GET /api/teams/:team/tasks?state=` | the İşler tab, newest first, 50 a page |
| `GET /api/tasks/:id` | one task and its trace: steps by station, time, verb, stops |
| `GET`, `POST /api/brains/:slug/teams/:team/messages` | the Sohbet tab |
| `GET /api/workers/:worker/cards`, `POST` a new version | versions; a new one waits in Bekleyen |
| `POST /api/workers/:worker/test` with `{ card_n }` | a dry run of that version on the team's gold set, kept as an `exam_run` |
| `POST /api/workers/:worker/pause`, `/resume` | `worker_switch` |
| `GET /api/teams/:team/analysis?weeks=12` | quality per week, where it goes wrong (stops by station and reason), money per week |

**Per-team caps.** New `budget` rows `team:<key>` (dollars a month). The wrapper checks them as a fourth cap, beside the worker's, the run's and the month's (`events.md`, Money rule 3).

## C7. Bekleyen (the Queue's calls)

| Call | Returns or does |
|---|---|
| `GET /api/queue?state=open` | every open item across the Brains, newest first, with its Brain, kind, title, what it points at |
| `POST /api/queue/:id/decide` with `{ decision, note? }` | closes it (`done` or `dismissed`), writes who and when, and does what the kind means (approve a group, a card version, meeting bilgi, a deck, a file's Brain) |

## C8. Toplantı

`POST /api/brains/:slug/meetings` with `{ title, day, text }` keeps the text as a `record` (kind `meeting`, origin `typed`, level 2) and starts the `debriefer` (job `meet`). It writes `need`, `ask`, `promise`, `objection`, `decision` with their passages as `proposed`; one `approve` item in Bekleyen takes them in one go. A transcript file goes through C2 with `doc_kind = transcript`.

## C9. Outputs: the deck (migration 0017)

- New sealed tables `output` (`id, brain_id, task_id, kind (deck), title, version, storage_key, sensitivity (worked out), state (draft | approved | sent), approved_by, created_at`) and `output_claim` (as `report_claim`). Kept under `brains/<brain id>/out/<output id>.pdf`. Approved in Bekleyen before it is shared.
- The PDF is drawn **in the access service** (Cloudflare Browser Run, once called Browser Rendering: its `/pdf` action takes HTML through a Worker binding; checked on Cloudflare's docs 5 Dec 2026), from HTML the `deck` worker wrote. The record service never reads claims.

## C10. Money only for newworker, and only where we look

- In v1 only our own people can sign in (roles `founder`, `engineer`; a `guest` cannot). The rule written now, for when customers come: money fields go only to those two roles; any other role and every share link gets `null`. A test holds it.
- `events.md` Money rule 7 changes: no running money in the top bar or the strip. Money shows in a task's trace (folded) and in Analiz. `GET /api/month` stays, read by Analiz.

## C11. The share link with a code, and the prospect's page (migration 0017)

- `share_link` gains `code_sha256`, `report_id` (the approved prospect's edition it shows), `tries`, `locked_at`.
- The code is checked **inside** the share functions of the database (`share_link_id()` today matches the token alone): token and code both, or nothing is read. Ten wrong codes lock the link.
- "5 gün uzat" moves `expires_at` by a function that writes an `audit` line, so the prospect keeps the same address.
- What a link reads gains two things: its own frozen `room` report, through a function; and the card, through a function that returns only the title, tags and the groups Biçim, Ne yapar and Nasıl çalışır, never Kim (it can name people) and never `for_us`.
- The prospect's page `/p/<token>` asks for the code, then shows that report, a Map read made for the link (under the share account, things that are not people, level 2 or lower) and the card. Read only. Every open writes `share_open`, as today.

## C12. Archive a Brain

`POST /api/brains/:slug/archive` sets `state = archived`, keeps its phase, stops its queued and waiting tasks (`stopped`, with the reason), and its links stop reading at once (already true). Destroy and Copy out stay out of v1.

---

## What version 2 fixed (from the independent review, checked in the code)

1. A frozen report could leak through a link: its level counted only cited claims, and claim ids in JSON had no key. Now `report_claim` and a separate prospect's edition (C4).
2. The card was unreadable for a link and unsealed, the code was checked only in app code with unlimited tries, and an extension changed the address (C11).
3. Moving areas D to O and H to F would have failed (question letters, the summary's key, frozen exam questions). Now no row moves; the type sets the area by trigger (C1).
4. The record service may run only `parser` and `fetcher` and cannot hold money; a round cap covered one task only. Now search runs in the access service through the wrapper, a named run caps the round, and a placeholder record carries each address (C5).
5. A null `brain_id` never passes the seal. Now required (C6).
6. A PDF drawn in the record service would read claims. Now drawn in the access service (C9).
Also added: the Queue's calls (C7), per-team caps (C6), `events.md` in the pages G1 changes, uploads one file per call (C2), archive stops tasks and keeps the phase (C12).

## Status

Approved as written, C1 to C12, with the area names above. Task G1 writes it.
