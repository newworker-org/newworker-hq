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
| Live | Server-sent events that read new steps by cursor every second | Hyperdrive does not document LISTEN and NOTIFY |

## Open source: plumbing yes, engine no

| Need | Pick | Note |
|---|---|---|
| Word, PowerPoint, Excel, HTML into text | MarkItDown (MIT) | Light, no model downloads. Keeps a small free machine small |
| PDF with layout, and scans | Docling (MIT) | Keeps positions. Downloads model weights, so it runs only where needed |
| Text from scans | Tesseract with the Turkish pack | Through Docling |
| Cleaning a web page into text | Trafilatura (Apache 2.0) | |
| Pages that need a browser | Playwright (Apache 2.0) | Only when a plain fetch fails |
| File and folder upload | Plain multipart upload | tus is dropped: no release since January 2025, and 50 MB files do not need resuming |
| Search the web | Brave Search API. Back-up: Tavily | About 1,000 free searches a month each |

Still to test on real files in task P1: whether page numbers survive in Docling and MarkItDown output, how much memory Docling needs, and Turkish quality on scans.

## Where it runs

See the table in `docs/plan.md`, "Starting small". Cloudflare Workers Paid at 5 dollars a month, Neon in Frankfurt, R2 with an EU bucket, Brave Search with Tavily as back-up.

## Not adopted

Ready-made knowledge-graph, memory or agent frameworks. They bring their own data shape and their own loop, and would become a second engine beside ours. We read them for ideas only.

## Rule for adding a dependency

A permissive licence (MIT, Apache 2.0, BSD), alive in the last six months, and it replaces code we would otherwise write and maintain. Anything else needs a line in this folder.

Lines for anything else:

- **Chivo and Chivo Mono** (`@fontsource/chivo`, `@fontsource/chivo-mono`), SIL Open Font License 1.1. Allowed: the licence lets us ship the font files with the HQ, and it does not reach our code. Decided 2026-11-26. This covers font files under OFL 1.1 in general, not other kinds of package.
