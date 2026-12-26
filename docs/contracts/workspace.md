# The workspace: calls under /api/c/work

Shapes: `packages/contracts/src/workspace.ts`. Every answer passes its shape before it leaves. The customer is read from the session, never from the address, a body or a header. A thing of another company answers like one that is not there (`not_found`).

Every call needs the customer's sign-in and an open right to the workspace (`customer_access.work`). Roles: `viewer` reads, `decider` also starts work and answers, `manager` also sets up, publishes, invites and pays. A call above the role answers `not_yours` and nothing changes.

`:team` is the key of a team version's file. `:no` is a case's number in the team.

| Call | Answer | Role |
|---|---|---|
| GET /frame | workFrame | viewer |
| GET /home | workHome | viewer |
| GET /approvals | workApprovals | viewer |
| POST /approvals/:id | workAnswer in, workApprovals out | decider; `limit` and `memory` for a manager |
| POST /approvals/:id/undo | workApprovals: the answer is taken back while `undoUntil` runs and nothing was built on it. Only decisions, only by who gave it | decider |
| GET /teams/:team | workTeam | viewer |
| GET /teams/:team/cases?q&stage&outcome&sector&sort&page | workCases | viewer |
| GET /teams/:team/cases/:no | workCase | viewer |
| GET /teams/:team/cases/:no/claims, /score, /questions, /places, /log, /report | workCaseClaims, workCaseScore, workCaseQuestions, workCasePlaces, workLog, workReport | viewer |
| POST /teams/:team/cases/:no/claims/:claim/refute | { why } in, workCase out. A person says a finding is wrong: it no longer counts, the score is counted again, the finding stays with who said so and why | decider |
| GET /teams/:team/runs?state&page | { rows: workRunRow[], total } | viewer |
| GET /teams/:team/runs/:id | workRun | viewer |
| GET /teams/:team/runs/:id/steps?stage | workRunSteps | viewer |
| POST /teams/:team/runs/:id/stop, /go-on | workRun | decider |
| GET /teams/:team/settings | workSettings, the published version | viewer |
| POST /teams/:team/plan | workPlanIn in, workPlan out. Saves and pays nothing | decider |
| POST /teams/:team/runs | workPlanIn in, workStarted out | decider |
| GET /teams/:team/config | workConfig | viewer |
| PUT /teams/:team/config/draft | workDraftIn in, workConfig out. `changed_since` when somebody else saved first | manager |
| DELETE /teams/:team/config/draft?rev | workConfig. `rev` is the draft the person saw; left out when none was open. `changed_since` when it is another by now | manager |
| POST /teams/:team/config/try | workTry | manager |
| POST /teams/:team/config/publish | workPublishIn in, workConfig out | manager |
| POST /teams/:team/config/restore/:n?rev | workConfig: version n as a new draft. `rev` as above: the open draft it takes the place of | manager |
| GET /teams/:team/outputs | workOutputs | viewer |
| GET /teams/:team/performance | workPerformance | viewer |
| GET /memory?kind&state&team&q, POST /memory, POST /memory/:id | workMemory; workMemoryIn, workMemoryChange in | viewer; decider |
| GET /log?who&kind&team&q&page | workLog | viewer |
| GET /system, POST /system/:product/ask | workSystem. The ask is a request in the hub | viewer; decider |
| GET /catalogue, POST /catalogue/:key/ask | workCatalogue | viewer; decider |
| GET /usage | workUsage | viewer |
| GET /people, POST /people/invite, POST /people/invite/:id/withdraw, POST /people/:id/role | workPeople; workInvited for an invitation | viewer; manager |
| GET /connections | workConnections | viewer |
| GET /setup, POST /setup/:step | workSetup | manager |
| GET /logos/:id | the picture, `image/png` or `image/webp`, never SVG | viewer |

**One patch, two uses.** `workPatch` holds only what differs from the published version. In a draft it becomes the next version. In a plan it is for this start alone: the server makes a version that is marked as belonging to the run, so the run keeps what it began with and the engine reads one kind of file.

**What a patch may not do,** whoever sends it: switch off a question that must be asked, open a place whose terms close it, change a locked gate, take a company off "never" for one run, raise a limit above the workspace's month. The answer is `not_possible` with a sentence.

**Approvals are read, not stored twice.** A case that waits for a decision or an answer, a run at its limit and a proposed memory are already rows. Only a gate that asks has a row of its own (`work_gate`).

An approval's `id` says which row it stands for, and its option keys are fixed:

| id | Options |
|---|---|
| `decision.<case>.<score, or state when that is newer>` | the keys of the team's `decisions`; without them one for each state a decision may lead to |
| `answer.<case>.<question key>` | `full`, `half`, `none`, `unknown`; for a stop rule that asks, `no`, `yes`, `unknown` |
| `gate.<gate row>` | `go_on`, `stop` |
| `limit.<run>.<limit it stood at>` | `raise` (gives `usd`), `end` |
| `memory.<memory>` | `accept`, `edit` (gives `text`), `refuse` |

A `limit` stands only while the run is the newest of its case and the case is open.

**An answer is given once.** The second one gets `already_answered` with a sentence. `answer` with `unknown` puts the case to rest. The id carries what was asked, so an answer to a question that is no longer the one that was seen gets the same word. `raise` needs more than the limit so far, at most `limit_usd_most` of `config/case-run.yaml` (also `limits.mostUsd` of the settings), and what the month still holds. `end` leaves the run stopped, with the reason `person`.

**Who may answer.** A gate's own `approver`, from the version the run was worked with; a decision asks the approver of the gate of the score. `limit` and `memory` ask a manager. `mine` and `who` say it, and frame, home and the counts of the teams hold only what this person may answer.

**What an answer leaves.** An answered row has `effect`, `next` and, for a decision of this person, `undoUntil` (30 minutes, and nothing built on it). The undo takes that row's `id`.

**A run that wrote no file** is no finished file in any count. Its `line` says what happened and what to do. `ms` is the time it worked, without the days a person did not answer.

**A plan.** Every reason a start refuses is a `stops` note, also what a patch may not do. `costUsd` is what such runs cost, whatever the limit is. `costUsd`, `calls` and `minutes` are the middle of this team's last 50 finished runs at the same depth (from the fifth part to the fourth). With fewer than three, calls and minutes are 0, the cost is 0 to the limit, and a note says that it is not known. `stops` among the notes: the start refuses for the same reason. A company that is `known` and can't be started says why in its line; one with a file that can go on is `ready` with `about`. `monthLeftUsd` is the limit less what was spent, as on the page of usage; a `stops` note names what running work may still take of it. No run starts before the set-up's first five steps are done.

**A draft** is saved whole, and `rev` is the draft's own number, or null when none was open. `restore` writes a draft that leads back; it is published like any other. An assumption that is called wrong leaves the next version's file, so the agents never read it again, and a restore can't bring it back. A half answer keeps its share when the full points change.

**Memory.** A line of a manager counts at once, one of a decider is a proposal. `GET /memory` also lists what the teams believe by their published settings, with `settings: {team, key}` and the id `settings.<team>.<key>`: such a line is corrected in the settings, never here. A run is given the active lines that stood at its order, of every team and of its own, and keeps those words (`case_run.setup`, `memory`). `team=all` in the filter: lines every team reads.

**A wish** (`/system/:product/ask`, `/catalogue/:key/ask`) is a request in the hub with the page it came from, written once while it is open. `POST /people/invite` answers 201 with workPeople and sends the mail; `sent` says whether it went. A new one takes the place of the open one to the same address. At most 20 a day, then `too_many`. `POST /people/:id/role` takes `{ role }`.

**The list of cases.** `sort` is `waiting` (when left out: what asks a person first, then what is at work, what rests, what is closed), `score`, `looked`, `name` or `no`. `outcome=none` finds the cases without a score. `q` finds a name without its marks too ("dis" finds "Diş"). A facet counts what the other filters leave.

**Refusals.** `not_signed_in` 401. `not_open`, `not_yours` 403. `not_found` 404. `bad_request` 400. `already_answered`, `changed_since` 409. `not_possible`, `over_limit` 422. `too_many` 429.

**The door says it too.** `POST /api/c/sign-in` and `GET /api/c/session` carry `work: true` for a person whose access opens the workspace, beside `hub: true` for the hub.

## How evidence is counted

By rule, never by feeling (`services/access/src/customer/work/evidence.ts`).

- **Read:** the needed places that were opened, of all needed places. A place that let nobody in was not opened. The gate of the coverage asks less: it counts every needed place that has a state, because a run that knows why a place stays shut has done its work there. A place is needed when the team's file says `required`; in a file without places, when a question that must be asked names it as a source.
- **Holds:** the findings that hold in their last check, of all that were checked.
- **strong:** read 70 % or more, and holds 90 % or more. **fair:** read 45 % or more, and holds 75 % or more. **thin:** everything below, and a case where nothing was checked yet.

`certainty` of one finding is the checker's own grade of the fact, unless the case speaks against it by now. Where nobody graded, it comes from what was done with it: 1 a second source confirms it, 2 the checker saw it on its page, 3 nobody checked it, 4 another finding says the opposite, 5 it fell in its check, 6 its page could not be opened. A guess and an unknown have none.

## Gates

A team's own `gates` come from its file. A team without any has the seven of `services/access/src/customer/work/gates.ts`: scope, quick, coverage, evidence, score, release, spend. Scope and spend are locked: a file that changes one gets ours back.

**What a gate does to a run** (`services/access/src/data/customer/run-gate.ts`). Only the gates in a team's own file stop a run. A team whose file names none works as its flow says, and publishing one change to a gate writes all of them into the new version. Code measures a gate once, behind its stage and before the next one costs anything, with the same sums as the pages.

| In the file | What happens |
|---|---|
| holds, `continue` | the run goes on |
| holds, `ask`; does not hold, `ask` | the run stops with the reason `gate` and a row in `work_gate`. `go_on` takes it up where it stood, `stop` ends it |
| does not hold, `stop` | the run ends there, and the case stays where it is |
| does not hold, `rest` | the run ends there, and the case goes to the first resting state of the file |
| does not hold, `repair` | coverage: the researcher gets one more order. evidence: what fell goes back once, as before. release: the lines are written once more. Still not enough, or nothing there to measure: it asks |

The gate of the score belongs to the flow: `ask` when it does not hold shows a person a case under the line too. A person always decides at its end, so it cannot be `continue`. The gate of the money is watched at every call; `limits.onLimit` = `stop` ends the run there and asks nobody. A quick look ordered alone passes no gate. `go-on` on a run that a gate stopped or that stayed under the line lets it through in the name of whoever pressed, who must be its approver. A gate a person let through although it had not held is `skipped` with `waved: true`, never `passed`. A question nobody answered before the words of the run went (`due`) is withdrawn, and a new run may start.

They pass in their order, spend apart: that one is watched all the time. One that stands behind a gate that asks or was not reached is `ahead`: its checks have no value yet.

## Where a line leads

`to` in the log and in a list is a path under the workspace's own address (`services/access/src/customer/work/paths.ts`): `/ekipler/:team`, `/ekipler/:team/dosyalar/:no`, the same with `/rapor`, `/ekipler/:team/calismalar/:run`, `/ekipler/:team/yapilandirma`, `/hafiza`, `/kisiler`, `/kurulum`. The screens put `/c/alan` in front.
