# Decision 3: what the HQ takes from the technical book

Status: proposed on 2026-11-26, after reading technical book v1.1 (42 pages, 118 decisions) against this plan. Codes like T10.4 are the book's own.

## The short answer

The book describes a Brain installed inside a customer's own Google Cloud, for many employees with different rights. The HQ is our own tool for a few founders, built from outside research. About half of the 118 decisions apply here. The other half is about a customer's cloud, their mail and exports, and legal promises to a customer.

The HQ is a sibling of the product, not the product. It shares the spine (records, passages, worker cards, the queue, money, the inbox, the look). It keeps its own knowledge model: graded claims from outside sources, where the product keeps dated facts from a customer's own files.

## Already in the plan

| Book | What |
|---|---|
| T2.1, T2.2, T2.3 | Two languages, one repository, the database is the contract, numbered migrations |
| T11.1 to T11.8 | Our own loop, the task table as queue, workers never wait, teams joined by events, the card, text is data, budgets and Stop |
| T12.1, T12.5, T12.7 | A model for each job, caching, a monthly ceiling |
| T14.6, T14.10, T14.11, T14.12 | Command bar, single-page app served by the access service, Base UI and Tailwind, live notices without content |
| T6.1, T7.1 | A reading route per file type, raw copy with a fingerprint, no speech or video |

## Changes to make now (migration 0002 and the contract pages)

| # | Change | Book | Why it matters here |
|---|---|---|---|
| 1 | Seal each Brain in the database: rules on every knowledge table that decide row by row, and hold for every account. Each piece of work names its service and its Brain. Without a Brain it gets no rows. A request through a share link signs in with an account of its own, capped at level 2. The seal stops a query that forgot its Brain. It does not stop the access service from naming any Brain: see `docs/contracts/data.md` | T10.1, T10.4, T15.4 | Today the seal is a coding rule. On the book's test database a cap kept in a setting was forged, and one forged query read 240,000 rows |
| 2 | No default sensitivity. A file nobody has sorted is level 3 until sorted | T10.7, audit change D | Our column defaults to level 1 and the drop to level 2. A low default fails open |
| 3 | Every claim carries when it was true and when we learned it, with the book's five date rules | T4.3 | An article from 2023 must not read as today's fact |
| 4 | Workers never fetch the web themselves. The record service fetches, stores the page as a record and flags text that addresses an AI. Fetch is read only. No tool takes a free address to send to | T8.7, T11.7 | Open web pages are where planted orders live |
| 5 | A context line on every passage | T6.3 | Fewer failed look-ups, cheap to add now |
| 6 | Two tiers for a file drop: every file is kept, read and searchable. Deep reading into claims runs inside a budget per drop, and asks first above it | T6.2 | A folder of 500 files must not spend without a yes |
| 7 | Package hygiene: locked versions, a 7-day wait on new releases, install scripts off | T16.14 | The repository is built by agents that install packages |

## Changes to make in later phases

| # | Change | Book | Phase |
|---|---|---|---|
| 8 | The trust ladder with the book's five rungs and trial numbers: 30 graded outputs, 9 in 10 accepted. A rejection needs a reason, and every rejection or correction becomes a test case for that worker | T10.11, T11.5, T14.4 | 4 |
| 9 | A changed card, prompt or model runs its test set before a person approves it. The approval card shows the score and the cost against the current version | T12.6, T13.3 | 4 |
| 10 | Planted traps in the test set: hidden instructions in pages, wrong claims in the queue | T13, T14.5 | 3 and 4 |
| 11 | A score line per worker (accept rate, runs, cost against its ceiling) as a view in Agents. The book's ninth place, the scoreboard, was missing here | T14, page 38 | 4 |
| 12 | The cloud draws at most 2,000 dots. Above that it groups and opens by level | T14.8 | 3 |
| 13 | Answers: code drops any sentence without a source, and a fixed line when the Brain holds nothing | T9.5 | 6 |
| 14 | Names: the six-step ladder, keys (domain and tax number for a company, e-mail for a person), never a merge on a name alone, one Turkish folding function, no CSS uppercase | T5.1, T5.2, T14.13 | 3 |
| 15 | A weekly dump that restores into plain PostgreSQL elsewhere, and a restore drill | T16.6, T16.12 | 7 |
| 16 | Erase a person, and keeping periods per kind | T16.6, T16.16 | 7 |

## Where the HQ goes against the book, on purpose

| Book | HQ | Consequence |
|---|---|---|
| The customer's Google Cloud, Frankfurt, Claude on Vertex AI in the EU (T1, T12.2) | Cloudflare in front, Claude on our own API key | The HQ does not rehearse a customer install, and model processing is not EU-only. Until that changes, the HQ holds public material and our own notes. Files a prospect gives us in confidence stay out |
| No passwords with us (T10.10) | Followed since the evening of 2026-11-26: Cloudflare Access checks a code sent by e-mail, for listed addresses only. No sign-up. The first plan that day was name and password | We store no password. Sessions are kept in the database |
| An ontology file and a generator (T3.1, T3.2, T14.2) | Fixed tables and fixed claim kinds | One user of the model, so a generator buys nothing |
| Meaning search with vectors (T9.1, T9.2) | Word search and links first | A company Brain is far under the book's 20,000-passage line for exact search |
| No worker opens the web | The research motor reads the open web, through change 4 | The point of the HQ is outside research |

## Not needed for the HQ

The environment module, keys project and key-off (T1). Mail, the administrator's export, the census, Workspace rules (T8.1 to T8.6). Masking and the vault (T10.8). The outside assistant door (T15). The promise register, incident clock, outside test and certification (T16).

## One open question for the lawyer

The HQ stores names and roles of people at prospect companies, taken from public sources. That is personal data, and we are the ones holding it. The book already lists fifteen questions for the lawyer in week 0. This should be one more.
