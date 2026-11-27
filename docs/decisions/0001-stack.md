# Decision 1: the stack and what we take from open source

Status: checked on 2026-11-26. Versions, licences, prices and free-tier limits are in `0002-checked-facts.md`, with a link for every line.

## The stack, taken from the technical book

| Concern | Pick | Why |
|---|---|---|
| Repository | One repository, two languages | Each side uses the language its libraries are written in. The database is the contract |
| Record service | Python, uv, FastAPI or plain runners | File reading libraries are Python |
| Access service | TypeScript, pnpm, Hono | One place that knows who is asking |
| HQ | React single-page app on Vite, served by the access service | One container, one address, one boundary |
| Routing and data | TanStack Router and TanStack Query | Typed routes, one cache that live events can mark stale |
| Components | Our own small set on Base UI primitives (`@base-ui/react`), Tailwind CSS | We own them and can make them dense |
| Tables | TanStack Table with TanStack Virtual | Long lists stay fast |
| Command bar | Our own, on Base UI | cmdk has had no release since March 2025, which breaks our own rule below |
| Cloud | react-force-graph (3D) | Fallback: our own canvas from the preview, or sigma.js |
| Database | PostgreSQL, plain numbered migrations | pgvector arrives with search, in its own migration |
| Queue | The `task` table | No second system to look in |
| Workers | Our own loop on the Messages API, official Anthropic SDK | No agent framework |
| Sign-in | Cloudflare Access in front: a one-time code by e-mail, only for listed addresses. The access service checks the signed Access token and keeps its own session in the database. No passwords stored | Agreed on 2026-11-26. Share links pass through a bypass rule for their own path. Identity Platform in phase 7 |
| Hosting | Cloudflare: a Worker for the access service, a Container for the record service | The domain is already there. See `0004-cloudflare-facts.md` |
| Live | The screen asks for new steps every second, with a cursor (`GET /api/live?after=`) | Hyperdrive does not document LISTEN and NOTIFY, and a short call fits a Worker better than a connection held open |

## Open source: plumbing yes, engine no

| Need | Pick | Note |
|---|---|---|
| Word, PowerPoint, Excel, HTML into text | The small libraries MarkItDown itself is built on, used directly | MarkItDown is dropped, see below |
| PDF with a text layer | pypdf (BSD) | Keeps the real page numbers. Measured in task P1: 1.5 seconds and 45 MB for 200 pages |
| PDF with layout, and scans | Docling (MIT) | Keeps positions. Downloads model weights, so it runs only where needed |
| Text from scans | Tesseract with the Turkish pack | Through Docling |
| Cleaning a web page into text | Trafilatura (Apache 2.0) | |
| Pages that need a browser | Playwright (Apache 2.0) | Only when a plain fetch fails |
| File and folder upload | Plain multipart upload | tus is dropped: no release since January 2025, and 50 MB files do not need resuming |
| Search the web | Brave Search API. Back-up: Tavily | About 1,000 free searches a month each |
| PostgreSQL from Python | asyncpg (Apache 2.0) | psycopg is LGPL, which is outside the rule below |
| PostgreSQL from TypeScript | `pg` (MIT) | The driver Hyperdrive recommends |

Tested in task P1 on 2026-11-26: MarkItDown does not keep PDF page numbers reliably (a page with only a picture vanished, so every later number was wrong), and it took 20 seconds and 128 MB where pypdf took 1.5 seconds and 45 MB. It also brings a file-type guesser with its own model and 45 MB of number libraries that we do not need. So it is dropped: the record service reads PDF with pypdf and Office files with the libraries underneath.

Still to test, when scans are built: whether page numbers survive in Docling output, how much memory it needs, and Turkish quality on scans.

## Where it runs

See the table in `docs/plan.md`, "Starting small". Cloudflare Workers Paid at 5 dollars a month, Neon in Frankfurt, R2 with an EU bucket, Brave Search with Tavily as back-up.

## Not adopted

Ready-made knowledge-graph, memory or agent frameworks. They bring their own data shape and their own loop, and would become a second engine beside ours. We read them for ideas only.

## Rule for adding a dependency

A permissive licence, alive in the last six months, and it replaces code we would otherwise write and maintain. Anything else needs a line in this folder.

Permissive means: MIT (and MIT-0, which asks for even less), Apache 2.0, BSD, ISC, the Python Software Foundation licence, and MPL 2.0 when we use the package as it is and do not change its files (for example the certificate list `certifi`).

"Alive" has one exception, because a strict reading shuts out the standard readers for Office files: a library may be older than six months when the file format it reads is frozen, it is widely used, and it has no open security warning on the day we add it. Each such library gets a line below with that day. A small helper that such a library pulls in, and that reads no file by itself, is covered by the library's line: it is named there with its licence.

A package that reads files people drop is held to more: no network use, no running of anything inside the file, and a test for each (see task P1).

Lines for anything else:

- **Office file readers under the "frozen format" exception** are listed here by task P1 with the day each was checked.
- **Security warnings, checked 2026-11-27** (task P1d): OSV (`api.osv.dev/v1/query`, PyPI) lists none for openpyxl 3.1.5, mammoth 1.13.0, pypdf 7.1.1 or cryptography 50.0.2. The same query for pypdf 3.0.0 lists 115, so an empty answer is a real answer.
- **cryptography 50.0.2** (Apache-2.0 OR BSD-3-Clause), so pypdf can open PDFs locked with AES against editing only. It brings **cffi 2.1.1** (MIT-0) and **pycparser 3.12** (BSD-3-Clause). MIT-0 is MIT without the duty to keep the notice, so it is more permissive than MIT, but it is not named above. Allowed. Decided 2026-11-27.
- **mammoth 1.13.0** (BSD-2-Clause), for Word files. It brings **cobble 0.1.4** (BSD), last released 2024-06-01: under the "frozen format" exception. Decided 2026-11-27.
- **openpyxl 3.1.5** (MIT), last released 2024-06-28, for Excel files. It brings **et-xmlfile 2.0.0** (MIT), last released 2024-10-25. Both under the "frozen format" exception. Decided 2026-11-27.
- **Chivo and Chivo Mono** (`@fontsource/chivo`, `@fontsource/chivo-mono`), SIL Open Font License 1.1. Allowed: the licence lets us ship the font files with the HQ, and it does not reach our code. Decided 2026-11-26. This covers font files under OFL 1.1 in general, not other kinds of package.
- **asyncpg** 0.32.0, Apache-2.0, released 2026-10-06. The record service's PostgreSQL driver, picked above. It brings nothing else on Python 3.13. It ships no type notes: `services/record/src/record_service/db.py` states the types it takes from it. Added by task P1b on 2026-11-27.
- **PyYAML** 6.0.3 (`pyyaml`), MIT, released 2025-09-29. Alive: 6.0.4 came out on 2026-11-20, which the 7-day rule does not let in yet. The record runner reads the worker cards (`workers/*.yaml`) with it, to learn which workers start after a file is read (`starts_on`), with `safe_load` only (no Python objects; a test checks it). It reads our own card files, never a file people drop, and it runs in the runner, not in the reading child. It brings nothing else. No security warning for 6.0.3 on OSV on 2026-11-27. Added by task P1c-follow on 2026-11-27.
- **jose** 6.2.18 (`jose`), MIT, released 2026-11-18. The access service checks the signed Cloudflare Access token and fetches the team's keys with it. It uses only Web Crypto and `fetch`, so it runs on Node and on a Worker. Added by task A1a on 2026-11-27.
- **The official Anthropic SDK** 1.11.0 (`@anthropic-ai/sdk`), Apache 2.0, released 2026-11-19. The one model provider of the money wrapper (`services/access/src/model/anthropic.ts`). It sends its requests with `fetch`, so it runs on a Worker too. Why 1.11.0 and not a newer one: 1.12.0 came out on 2026-11-20 at 16:18 UTC, 1.13.0 on 2026-11-23 and 1.14.0 on 2026-11-24. The SDK went into the lock file on 2026-11-27 at 08:53 UTC, when 1.12.0 was still a few hours short of 7 days, so 1.11.0 was the newest release the 7-day rule let in. It pulls in three helpers: `standardwebhooks` 1.3.0 (MIT, 2026-11-17), `@opentelemetry/api` 1.10.0 (Apache 2.0, 2026-10-20), and `json-schema-to-ts` 3.1.1 (MIT, last release 2024-08-29). `@opentelemetry/api` is loaded with the client and does nothing until someone sets up tracing, which we do not. `json-schema-to-ts` is older than six months: the SDK names it only in its type files (checked in `node_modules`), so none of its code runs. `standardwebhooks` brings two more, and both load with the SDK's client: `fast-sha256` 1.3.0 (Unlicense, released 2020-01-16) and `@stablelib/base64` 1.0.1 (MIT, released 2021-05-21). Both are older than six months. They are small and finished, and the SDK uses them only to check the signature of a webhook, which we never receive or check. The Unlicense puts the code in the public domain and asks for nothing, so it is taken like MIT-0: more permissive than MIT, and allowed (coordinator's decision, 2026-11-27). Each comes because the SDK requires it, not on its own. Added by task A1b on 2026-11-27.
- **js-yaml** 5.5.0 (`js-yaml`), MIT, released 2026-10-15. Already used by the repository's scripts. The access service now reads worker cards (`workers/*.yaml`) with it, on Node only, with the core schema (no custom types). Added to the access service by task A1b on 2026-11-27.
- **wrangler** 4.165.0 (`wrangler`), MIT OR Apache-2.0, released 2026-11-18, Cloudflare's own tool. A development tool of the access service only: it builds the Worker, runs it on a laptop (`wrangler dev`) and deploys it. Why 4.165.0: 4.166.0 came out on 2026-11-20 at 18:13 UTC and was a few hours short of 7 days when it went into the lock file on 2026-11-27. It brings 72 packages, and none of them is in the Worker it builds: the bundle holds our own code, `pg` and its helpers, hono, zod and jose. The Node modules that `pg` asks for (net, tls, crypto and the rest) come from the Workers runtime itself, through the `nodejs_compat` flag, not from a package (round 1 review of pull request 21: "unenv" occurs nowhere in the dry-run bundle or its source map). Two licences among them are not named above: **`@img/sharp-libvips-linux-x64`** 1.3.4 (LGPL-3.0-or-later), the image library under `sharp` 0.35.5 (Apache 2.0), which wrangler's local runtime `miniflare` pulls in; and **`@speed-highlight/core`** 1.2.24 (CC0-1.0), which colours code in its error pages. CC0 puts the code in the public domain, so it is taken like MIT-0 and the Unlicense. The LGPL library is a ready-made shared library that only the local tool loads; nothing of it is in what we deploy, and we do not change it. Proposed by task X1a on 2026-11-27; the coordinator decides whether the LGPL part is allowed for a tool that never ships.
- **The LGPL library under wrangler is a development tool only**, checked 2026-11-27 by the second reviewer of pull request 21. `@img/sharp-libvips-linux-x64` 1.3.4 (LGPL-3.0-or-later) comes only as devDependencies, then wrangler 4.165.0, then miniflare 5.20261118.0-beta, then sharp 0.35.5. It is installed on laptops and on the CI and deploy machines as part of the local tool. The dry-run bundle (`worker.js`) holds no "sharp" and no "libvips", and its source map lists no such package. So nothing of it is shipped or changed, and the LGPL asks nothing of us. Allowed as a tool's dependency that never ships; a library under LGPL in what we deploy would still need its own line.
- **No S3 package for R2 in the record service.** The record service needs two calls (GET and PUT of one object), signed with AWS Signature Version 4. `boto3` 1.44.12 (Apache 2.0) would bring `botocore`, `s3transfer` and `urllib3`, and three helpers older than six months, each needing a line here: `jmespath` 1.1.0 (MIT, 2026-01-22), `python-dateutil` 2.9.0.post0 (botocore keeps it below 3.0; 2024-03-01) and `six` 1.17.0 (MIT, 2024-12-04), checked on PyPI on 2026-11-27. That is a lot for about 100 lines we can write and check ourselves. So `services/record/src/record_service/r2.py` uses the standard library only, and a test checks its signature against Amazon's own published example. The stand-in R2 for its tests (`services/record/tests/fake_r2.py`) is our own too, on the standard library's `http.server`. The access service's tests use the local R2 that `wrangler` already brings (miniflare 5.20261118.0-beta, MIT, already in the lock file). Nothing new is installed. Noted by task X1b on 2026-11-27.
