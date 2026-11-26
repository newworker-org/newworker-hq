# Decision 1: the stack and what we take from open source

Status: proposed on 2026-11-26. Versions, licences and free-tier limits are checked by task R1 and written into `0002-checked-facts.md` before phase 1 closes.

## The stack, taken from the technical book

| Concern | Pick | Why |
|---|---|---|
| Repository | One repository, two languages | Each side uses the language its libraries are written in. The database is the contract |
| Record service | Python, uv, FastAPI or plain runners | File reading libraries are Python |
| Access service | TypeScript, pnpm, Hono | One place that knows who is asking |
| HQ | React single-page app on Vite, served by the access service | One container, one address, one boundary |
| Routing and data | TanStack Router and TanStack Query | Typed routes, one cache that live events can mark stale |
| Components | Our own small set on Base UI primitives, Tailwind CSS | We own them and can make them dense |
| Tables | TanStack Table with TanStack Virtual | Long lists stay fast |
| Command bar | cmdk | Small and proven |
| Cloud | react-force-graph (3D) | Fallback: our own canvas from the preview, or sigma.js |
| Database | PostgreSQL, plain numbered migrations | pgvector arrives with search, in its own migration |
| Queue | The `task` table | No second system to look in |
| Workers | Our own loop on the Messages API, official Anthropic SDK | No agent framework |
| Sign-in | Google sign-in, allow-listed e-mails | Identity Platform in phase 7 |

## Open source: plumbing yes, engine no

| Need | Candidate | To check |
|---|---|---|
| Reading PDF, Word, PowerPoint, Excel into text with pages | Docling. Others: MarkItDown, Unstructured | Licence, Turkish text, speed on a small machine, page numbers kept |
| Text from scans | Tesseract, or the reader built into the pick above | Turkish quality |
| Cleaning a web page into text | Trafilatura | Licence |
| Pages that need a browser | Playwright | Cost on a free machine |
| Large or folder uploads | Uppy with tus, or a plain multipart upload | Whether we need resumable uploads at 50 MB |
| Search the web | A search API with a free tier | Price per 1,000 searches, terms |

**Not adopted:** ready-made knowledge-graph, memory or agent frameworks. They bring their own data shape and their own loop, and would become a second engine beside ours. We read them for ideas only.

## Rule for adding a dependency

A permissive licence (MIT, Apache 2.0, BSD), alive in the last six months, and it replaces code we would otherwise write and maintain. Anything else needs a line in this folder.
