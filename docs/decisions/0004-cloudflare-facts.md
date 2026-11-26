# Decision 4: Cloudflare facts (2026-11-26)

All rows were read on official pages today. "not confirmed" means I did not find it on an official page.
Links are shortened: L = https://developers.cloudflare.com

## A. Workers plans
| Item | Value | Source |
|---|---|---|
| Price | Free $0. Paid $5/month minimum per account | L/workers/platform/pricing/ |
| Requests | Free 100,000/day. Paid 10M/month included, then $0.30 per million | L/workers/platform/pricing/ |
| CPU time per HTTP request | Free 10 ms. Paid default 30 s, max 5 min | L/workers/platform/limits/ |
| CPU billing | Paid: 30M CPU ms included, then $0.02 per million. No charge for duration (waiting on network is free) | L/workers/platform/pricing/ |
| Wall time, HTTP | No hard limit while the client stays connected (both plans) | L/workers/platform/limits/ |
| Wall time, Cron Trigger | 15 min (both plans). CPU 10 ms Free; Paid 30 s default, up to 5 min | L/workers/platform/limits/ |
| Wall time, Queue consumer | 15 min (both plans). CPU 30 s default, up to 5 min | L/queues/platform/limits/ |
| Subrequests per request | Free 50. Paid 10,000 default (up to 10M) | L/workers/platform/limits/ |
| Cron Triggers | Free 5 per account. Paid 1,000 | L/workers/platform/limits/ |
| Memory per isolate | 128 MB | L/workers/platform/limits/ |
| Script size | 64 MiB uncompressed (both plans, per this page) | L/workers/platform/limits/ |
| Static assets | Free 20,000 files per version; Paid 100,000. 25 MiB per file | L/workers/platform/limits/ |
| Long SSE response | The limits page does not name SSE. A streaming response stays alive while the client is connected, no hard limit. Old-runtime processes give streams up to 20 min to finish on updates, so clients must reconnect. | L/workers/platform/limits/ |

## B. PostgreSQL from Workers
| Item | Value | Source |
|---|---|---|
| Hyperdrive on Free | Yes. 100,000 queries/day; unlimited on Paid. Pooling and caching free | L/hyperdrive/platform/pricing/ |
| Hyperdrive limits (same on both plans unless noted) | 10 configs Free (25 Paid); ~20 origin connections Free (~100 Paid); 60 s max query; 15 s connect timeout; 10 min idle; cached result up to 50 MB | L/hyperdrive/platform/limits/ |
| LISTEN/NOTIFY | not confirmed (not mentioned on the pooling or caching pages) | L/hyperdrive/concepts/connection-pooling/ |
| `SET` in a transaction | Supported "for the duration of a transaction or a query"; connection is RESET afterwards | L/hyperdrive/concepts/connection-pooling/ |
| `SET LOCAL`, `set_config(..., true)`, row-level security | not confirmed (page does not mention them). Behaviour is plausible but untested | same |
| Session-level advisory locks | Not supported. Transaction-level locks are | same |
| Prepared statements | Named ones supported in `pg` and `postgres.js` | same |
| Drivers | `pg` (recommended, min 8.16.3), `postgres` (min 3.4.5, do not set `prepare: false`), Drizzle, Kysely | L/hyperdrive/examples/connect-to-postgres/ |
| `nodejs_compat` | Needed for drivers. From compatibility date 2026-08-04 it is on by default; earlier dates need the flag | same |
| Neon with Hyperdrive | Use the direct (non-pooled) Neon string. Use `pg` or `postgres.js`, not the Neon serverless driver. Make a separate role | L/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/ |
| Neon page on neon.com | not read; the Cloudflare page above was enough | - |

## C. Cloudflare Containers
| Item | Value | Source |
|---|---|---|
| Status | Generally available since 2026-04-13 on Workers Paid. Snapshots and the `durable_object` scheduling policy are still public beta | L/changelog/post/2026-04-13-containers-sandbox-ga/ ; L/containers/pricing/ |
| Plan | Workers Paid ($5/month). Free plan: N/A | L/containers/pricing/ |
| Instance types | lite 1/16 vCPU, 256 MiB, 2 GB; basic 1/4, 1 GiB, 4 GB; standard-1 1/2, 4 GiB, 8 GB; standard-2 1, 6 GiB, 12 GB; standard-3 2, 8 GiB, 16 GB; standard-4 4, 12 GiB, 20 GB | L/containers/platform-details/limits/ |
| Price | Memory $0.0000025/GiB-s; CPU $0.000020/vCPU-s; disk $0.00000007/GB-s | L/containers/pricing/ |
| Included per month | 25 GiB-hours memory, 375 vCPU-minutes, 200 GB-hours disk; 1 TB egress in NA/EU | L/containers/pricing/ |
| Idle or sleeping | Billing stops when the instance sleeps. While running, CPU is billed on active use; memory and disk on the provisioned size, per 10 ms. Billing of memory/disk during sleep beyond "charges stop": not confirmed | L/containers/pricing/ |
| Cold start | "Often 1-3 seconds" (image size and start code matter). Time to load Docling model weights: not confirmed | L/containers/platform-details/architecture/ |
| Max run time | No fixed maximum. No guaranteed minimum either; host restarts can stop it | L/containers/faq/ |
| Sleep-after | Set with `setInactivityTimeout()`; without one, it stops soon after the Durable Object goes idle. A property literally named `sleepAfter`: not confirmed | L/containers/platform-details/architecture/ ; L/containers/platform-details/scaling-and-routing/ |
| Image size | "Same as instance disk space" (max 20 GB); 50 GB total image storage | L/containers/platform-details/limits/ |
| Any Docker image | Docs say any language and runtime; build for `linux/amd64`. No restriction on ML libraries stated. Not tested | L/containers/ ; L/containers/platform-details/architecture/ |
| How started | Worker code, usually through a Durable Object calling `ctx.container.start()`; start returns before ready, so poll health | L/containers/ |
| Cron wakes it | Yes. A Cron Trigger calls a Durable Object that starts the container and waits with `monitor()`. Must finish inside Cron limits | L/containers/examples/cron/ |
| Disk | Ephemeral; fresh from image on restart. Snapshots (beta) or FUSE mounts for persistence | L/containers/platform-details/architecture/ |
| Outbound | Open to the internet by default. `enableInternet: false` blocks it; then only HTTP/HTTPS can be intercepted, raw TCP (Postgres) is denied. Outbound request body 100 MiB | L/containers/platform-details/outbound-traffic/ ; L/containers/platform-details/limits/ |
| R2 from container | Via a Worker binding guide, or S3 API over the internet. Details on the binding page not read | L/containers/platform-details/outbound-traffic/ |
| EU pinning | Yes. Set `jurisdiction: eu` (EEUR, WEUR) or the Durable Object jurisdiction. Covers where it runs, not where images are stored | L/containers/platform-details/placement/ |

## D. Workers AI Markdown Conversion
| Item | Value | Source |
|---|---|---|
| File types | PDF; images (jpeg, jpg, png, webp, svg, gif, bmp); HTML; XML; xlsx, xlsm, xlsb, xls, et, docx; ods, odt; csv; numbers. No .pptx, .doc or .ppt listed | L/workers-ai/features/markdown-conversion/supported-formats/ |
| Price | "Free for most format conversions". Image conversion uses AI models and may cost | L/workers-ai/features/markdown-conversion/ |
| Size limits | not confirmed (none stated; only image resize to 1280x720) | L/workers-ai/features/markdown-conversion/how-it-works/ |
| PDF pages/positions | Pages are parsed in sequence; plain text returned "as-is" without a tag structure. Page numbers or positions in the output: not confirmed | same |
| OCR for scans/images | not confirmed. Images get an object-detection model plus a description model, not documented as text recognition | same |
| Turkish | Not mentioned | same |

## E. Password hashing
| Item | Value | Source |
|---|---|---|
| Web Crypto PBKDF2 max iterations | not confirmed (PBKDF2 is listed as supported; no iteration cap documented) | L/workers/runtime-apis/web-crypto/ |
| `node:crypto` scrypt | Supported with `nodejs_compat` (`scrypt`, `scryptSync`, `pbkdf2`) | L/workers/runtime-apis/nodejs/crypto/ |
| argon2 | Not supported ("`argon2` and `argon2Sync` are not supported") | same |
| CPU guidance for hashing on Free | not confirmed. Free gives 10 ms CPU per request, so a proper hash will probably exceed it (my inference). Over-limit gives Error 1102 | L/workers/platform/limits/ |

## F. Queues, Workflows, Durable Objects
| Item | Value | Source |
|---|---|---|
| Queues on Free | Yes. 10,000 operations/day, retention fixed at 24 h | L/queues/platform/pricing/ |
| Queue limits | Message 128 KB; batch 100; 5,000 msg/s per queue; consumer wall time 15 min | L/queues/platform/limits/ |
| Workflows on Free | Yes. 1,024 steps per workflow (Paid 10,000, up to 25,000). Step CPU 10 ms Free, 30 s Paid. Step wall time unlimited. 100 concurrent instances Free | L/workflows/reference/limits/ |
| Durable Objects on Free | Yes, SQLite-backed only. 5 GB total storage, 100,000 requests/day, 100,000 rows written/day | L/durable-objects/platform/pricing/ |
| DO per-object storage on Free | Conflicting on the limits page (10 GB in the table, 1 GB in the FAQ): not confirmed | L/durable-objects/platform/limits/ |
| Live-event fan-out | WebSocket Hibernation API is labelled recommended. The page does not mention fan-out and says nothing about SSE from a Durable Object: not confirmed | L/durable-objects/best-practices/websockets/ |

## G. R2 from a Worker
| Item | Value | Source |
|---|---|---|
| Max request body to a Worker | Set by the zone plan: Free 100 MB, Pro 100 MB, Business 200 MB, Enterprise up to 5 GB. Over the limit gives 413. 50 MB files fit on every plan | L/workers/platform/limits/ |
| Presigned URLs | GET, HEAD, PUT, DELETE; 1 s to 7 days; S3 endpoint only, not custom domains; set CORS; POST not supported | L/r2/api/s3/presigned-urls/ |
| EU jurisdiction | Yes: create bucket with jurisdiction `eu`; Worker binding takes a `jurisdiction` field; cannot change later | L/r2/reference/data-location/ |
| Free tier per month | 10 GB-month storage, 1M Class A, 10M Class B; egress free. Beyond: $0.015/GB-month | L/r2/pricing/ |

## H. Cloudflare Access (Zero Trust Free)
| Item | Value | Source |
|---|---|---|
| Free plan | $0, 50 users | https://www.cloudflare.com/plans/sase-zero-trust.md |
| One-time PIN | Supported; PIN valid 10 min, single use. Not added automatically; an admin must add it | L/cloudflare-one/identity/one-time-pin/ |
| Bypass a path | Yes: make a separate Access application for the path and give it a Bypass policy (Include: Everyone). Bypass cannot use identity rules; a Worker intercepting the request can break some Bypass cases | L/cloudflare-one/access-controls/policies/ |

## I. Deployment
| Item | Value | Source |
|---|---|---|
| wrangler-action latest | v4.1.3 (marked Latest; page showed "24 Sep", year not shown). Defaults to Wrangler v4 | https://github.com/cloudflare/wrangler-action/releases |
| Token permissions | "Edit Cloudflare Workers" template plus extra permissions for R2, Hyperdrive and custom domains/DNS. Exact permission names: not confirmed | L/workers/wrangler/ci-cd/ |
| Secrets from CI | `secrets:` input lists names; each must be set in the step `env` from GitHub secrets | https://github.com/cloudflare/wrangler-action |
| Workers Builds | Connects GitHub, GitLab or Artifacts repo; root directory setting; logs kept 90 days. pnpm monorepo: not confirmed. Plan limits: not confirmed | L/workers/ci-cd/builds/ |
| Custom domain | `routes` entry with `pattern` and `custom_domain = true`, or dashboard. DNS record and certificate are created for you. No wildcards; hostname must have no CNAME. Same-account zone: implied, not stated | L/workers/configuration/routing/custom-domains/ |

## J. Data location
| Item | Value | Source |
|---|---|---|
| Workers only in EU | Regional Services (Enterprise add-on) lists "running Workers scripts" inside a chosen region such as the EU. Not on Free/Pro/Business | L/data-localization/regional-services/ |
| Data Localization Suite | Enterprise-only paid add-on | L/data-localization/ |
| Smart Placement | All Workers plans. Moves the Worker near slow backends. No EU or residency statement. Hints like `azure:westeurope` exist (plan: not confirmed) | L/workers/configuration/placement/ |
| Durable Object `eu` | Object runs and stores data only in the EU. Plan needed: not confirmed. Object ID is logged outside the EU | L/durable-objects/reference/data-location/ |

## K. Anthropic TypeScript SDK
| Item | Value | Source |
|---|---|---|
| Workers listed | Yes: "Cloudflare Workers" is in the supported runtimes list | https://github.com/anthropics/anthropic-sdk-typescript (README, main) |
| Latest version | `@anthropic-ai/sdk` 1.14.0, published 2026-11-24 | https://registry.npmjs.org/@anthropic-ai/sdk |

## L. Cloudflare Tunnel
| Item | Value | Source |
|---|---|---|
| Price on Free | not confirmed. Docs say only "available on all plans"; I found no price statement on official pages | L/tunnel/ |
| Fronts a container elsewhere | Yes. `cloudflared` makes outbound-only connections; no inbound ports or public IP; map a hostname to `http://localhost:PORT` | L/tunnel/ ; L/cloudflare-one/connections/connect-networks/ |

## M. Recommendation
Costs are my arithmetic from the rows above. Neon, Anthropic API and the other host's price are not included (not read today).
1. All on Workers, no Python: $5/month (Paid). Free is too tight (10 ms CPU, 50 subrequests, no cheap hashing). Catch: Markdown Conversion has no OCR, page numbers or Turkish confirmed, and no .pptx.
2. Workers plus one Container for Python: about $5 to $10/month. standard-1 (4 GiB) running 100 h/month is about $3.6 of memory before the 25 GiB-h credit. Catch: Docling model download on each cold start, ephemeral disk, EU only via jurisdiction.
3. Cloudflare in front, two containers on another host: $0 on Cloudflare plus that host's bill (not confirmed). Catch: a second account to run, and Tunnel price not confirmed.
Pick: shape 2, with long Claude tasks run as Queue consumers or Workflows on Workers Paid (15 min wall time, waiting is not billed), and the container only for Docling. One account, one bill, about $5 to $10.
The pick depends on: Paid price and no duration charge (A), Hyperdrive with the direct Neon string (B), Containers GA and EU jurisdiction (C), scrypt available but argon2 not (E), and the 100 MB body limit (G). If Docling cold start proves too slow, fall back to shape 1 for text PDFs and Office.
