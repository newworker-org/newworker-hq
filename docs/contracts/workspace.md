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
| GET /teams/:team | workTeam | viewer |
| GET /teams/:team/cases?q&stage&outcome&sector&sort&page | workCases | viewer |
| GET /teams/:team/cases/:no | workCase | viewer |
| GET /teams/:team/cases/:no/claims, /score, /questions, /places, /log, /report | workCaseClaims, workCaseScore, workCaseQuestions, workCasePlaces, workLog, workReport | viewer |
| GET /teams/:team/runs?state&page | { rows: workRunRow[], total } | viewer |
| GET /teams/:team/runs/:id | workRun | viewer |
| GET /teams/:team/runs/:id/steps?stage | workRunSteps | viewer |
| POST /teams/:team/runs/:id/stop, /go-on | workRun | decider |
| GET /teams/:team/settings | workSettings, the published version | viewer |
| POST /teams/:team/plan | workPlanIn in, workPlan out. Saves and pays nothing | decider |
| POST /teams/:team/runs | workPlanIn in, workStarted out | decider |
| GET /teams/:team/config | workConfig | viewer |
| PUT /teams/:team/config/draft | workDraftIn in, workConfig out. `changed_since` when somebody else saved first | manager |
| DELETE /teams/:team/config/draft | workConfig | manager |
| POST /teams/:team/config/try | workTry | manager |
| POST /teams/:team/config/publish | workPublishIn in, workConfig out | manager |
| POST /teams/:team/config/restore/:n | workConfig: version n as a new draft | manager |
| GET /teams/:team/outputs | workOutputs | viewer |
| GET /teams/:team/performance | workPerformance | viewer |
| GET /memory?kind&state&team&q, POST /memory, POST /memory/:id | workMemory; workMemoryIn, workMemoryChange in | viewer; decider |
| GET /log?who&kind&team&q&page | workLog | viewer |
| GET /system, POST /system/:product/ask | workSystem. The ask is a request in the hub | viewer; decider |
| GET /catalogue, POST /catalogue/:key/ask | workCatalogue | viewer; decider |
| GET /usage | workUsage | viewer |
| GET /people, POST /people/invite, POST /people/:id/role | workPeople | viewer; manager |
| GET /connections | workConnections | viewer |
| GET /setup, POST /setup/:step | workSetup | manager |
| GET /logos/:id | the picture, `image/png` or `image/webp`, never SVG | viewer |

**One patch, two uses.** `workPatch` holds only what differs from the published version. In a draft it becomes the next version. In a plan it is for this start alone: the server makes a version that is marked as belonging to the run, so the run keeps what it began with and the engine reads one kind of file.

**What a patch may not do,** whoever sends it: switch off a question that must be asked, open a place whose terms close it, change a locked gate, take a company off "never" for one run, raise a limit above the workspace's month. The answer is `not_possible` with a sentence.

**Approvals are read, not stored twice.** A case that waits for a decision or an answer, a run at its limit and a proposed memory are already rows. Only a gate that asks has a row of its own (`work_gate`).

An approval's `id` says which row it stands for, and its option keys are fixed:

| id | Options |
|---|---|
| `decision.<case>` | the keys of the team's `decisions`; without them one for each state a decision may lead to |
| `answer.<case>` | `full`, `half`, `none`, `unknown`; for a stop rule that asks, `no`, `yes`, `unknown` |
| `gate.<gate row>` | `go_on`, `stop` |
| `limit.<run>` | `raise` (gives `usd`), `end` |
| `memory.<memory>` | `accept`, `edit` (gives `text`), `refuse` |

A `limit` stands only while the run is the newest of its case and the case is open.

**The list of cases.** `sort` is `waiting` (when left out: what asks a person first, then what is at work, what rests, what is closed), `score`, `looked`, `name` or `no`. `outcome=none` finds the cases without a score. `q` finds a name without its marks too ("dis" finds "Diş"). A facet counts what the other filters leave.

**Refusals.** `not_signed_in` 401. `not_open`, `not_yours` 403. `not_found` 404. `bad_request` 400. `already_answered`, `changed_since` 409. `not_possible`, `over_limit` 422. `too_many` 429.

**The door says it too.** `POST /api/c/sign-in` and `GET /api/c/session` carry `work: true` for a person whose access opens the workspace, beside `hub: true` for the hub.

## How evidence is counted

By rule, never by feeling (`services/access/src/customer/work/evidence.ts`).

- **Read:** the needed places that were opened, of all needed places. A place that let nobody in was not opened. A place is needed when the team's file says `required`; in a file without places, when a question that must be asked names it as a source.
- **Holds:** the findings that hold in their last check, of all that were checked.
- **strong:** read 70 % or more, and holds 90 % or more. **fair:** read 45 % or more, and holds 75 % or more. **thin:** everything below, and a case where nothing was checked yet.

`certainty` of one finding, from what was done with it: 1 a second source confirms it, 2 the checker saw it on its page, 3 nobody checked it, 4 another finding says the opposite, 5 it fell in its check, 6 its page could not be opened. A guess and an unknown have none.

## Gates

A team's own `gates` come from its file. A team without any has the seven of `services/access/src/customer/work/gates.ts`: scope, quick, coverage, evidence, score, release, spend. Scope and spend are locked: a file that changes one gets ours back.

They pass in their order, spend apart: that one is watched all the time. One that stands behind a gate that asks or was not reached is `ahead`: its checks have no value yet.

## Where a line leads

`to` in the log and in a list is a path under the workspace's own address (`services/access/src/customer/work/paths.ts`): `/ekipler/:team`, `/ekipler/:team/dosyalar/:no`, the same with `/rapor`, `/ekipler/:team/calismalar/:run`, `/ekipler/:team/yapilandirma`, `/hafiza`, `/kisiler`, `/kurulum`. The screens put `/c/alan` in front.
