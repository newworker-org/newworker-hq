# Decision 2: checked facts (2026-11-26)

Read on 2026-11-26. "not confirmed" means I could not read it on an official page. Release dates and licences for packages come from the official package registries (PyPI, npm), because the repository release pages were empty or blocked. Page limits and prices can change without notice.

## A. Reading files into text

| Item | Value | Source link |
|---|---|---|
| Docling licence | MIT (models have their own licences) | https://github.com/docling-project/docling |
| Docling latest release | 2.154.0, 2026-11-26 | https://pypi.org/project/docling/ |
| Docling formats | PDF, DOCX, PPTX, XLSX, HTML, PNG, JPEG, TIFF, BMP, WEBP, and more. Old DOC/XLS/PPT need LibreOffice | https://docling-project.github.io/docling/usage/supported_formats/ |
| Docling positions | Bounding boxes and provenance kept. Page numbers: not confirmed on the page | https://docling-project.github.io/docling/concepts/docling_document/ |
| Docling scans and Turkish | OCR engines: RapidOCR, EasyOCR, Tesseract, others. Turkish not named; check each engine's language list. Tesseract has Turkish (below) | https://docling-project.github.io/docling/concepts/OCR/ |
| Docling weight | PDF needs model weights from Hugging Face. DOCX and PPTX need none. Can be pre-downloaded for offline use. Memory need: not confirmed | https://docling-project.github.io/docling/faq/ |
| MarkItDown licence | MIT | https://github.com/microsoft/markitdown |
| MarkItDown latest release | 0.1.9, 2026-10-21 | https://pypi.org/project/markitdown/ |
| MarkItDown formats | PDF, PowerPoint, Word, Excel, images, HTML, CSV, JSON, XML, ZIP, EPUB | https://github.com/microsoft/markitdown |
| MarkItDown positions | Page numbers: not confirmed (only an Azure cloud example shows page markers) | https://github.com/microsoft/markitdown |
| MarkItDown scans | No local OCR. OCR needs an LLM vision plugin or Azure services. Turkish: not confirmed | https://github.com/microsoft/markitdown |
| MarkItDown weight | No model downloads for local converters. Memory need: not confirmed | https://github.com/microsoft/markitdown |
| Unstructured licence | Apache-2.0 | https://github.com/Unstructured-IO/unstructured |
| Unstructured latest release | 0.27.38, 2026-11-24 | https://pypi.org/project/unstructured/ |
| Unstructured formats | PDF, Word, PowerPoint, Excel, HTML, images, email. Each needs an extra | https://github.com/Unstructured-IO/unstructured |
| Unstructured positions | Word page numbers kept when page breaks exist. Coordinates: not confirmed | https://docs.unstructured.io/open-source/core-functionality/partitioning |
| Unstructured scans | Tesseract via a `languages` option. Turkish depends on the Tesseract pack | https://docs.unstructured.io/open-source/core-functionality/partitioning |
| Unstructured weight | Needs libmagic, poppler, tesseract, libreoffice. `hi_res` needs local models. Memory: not confirmed | https://github.com/Unstructured-IO/unstructured |
| Tesseract Turkish | "tur" listed in all data versions | https://tesseract-ocr.github.io/tessdoc/Data-Files-in-different-versions.html |
| Best fit, small free machine | MarkItDown: lightest, but no local OCR. Pair with Tesseract for scans | (judgement from rows above) |
| Best fit, quality | Docling: layout, positions, several OCR engines. Heavier because of model weights | (judgement from rows above) |

## B. Web pages and search

| Item | Value | Source link |
|---|---|---|
| Trafilatura | Apache-2.0. Latest 2.4.0, 2026-11-23 | https://pypi.org/project/trafilatura/ |
| Playwright (Python) | Apache-2.0. Latest 1.65.2, 2026-11-14 | https://pypi.org/project/playwright/ |
| Crawl4AI | Apache-2.0. Latest 0.9.6, 2026-11-20 | https://pypi.org/project/crawl4ai/ |
| Firecrawl free | 1,000 credits a month, no card. About 1,000 pages or 500 searches. 2 concurrent. Rate limit 10 a minute for scrape and search | https://www.firecrawl.dev/pricing |
| Firecrawl entry price | Hobby: $19 a month ($16 yearly), 5,000 credits | https://www.firecrawl.dev/pricing |
| Brave Search API | $5 per 1,000 requests. $5 free credit each month (about 1,000 searches). The homepage also says "up to $20 in free calls": the two disagree | https://brave.com/search/api/ |
| Tavily | 1,000 free credits a month, no card. $0.008 a credit after. Basic search 1 credit, advanced 2 (about $8 per 1,000 basic) | https://www.tavily.com/pricing and https://docs.tavily.com/documentation/api-credits |
| Exa | $10 free credit, reset monthly. Lite search $4 per 1,000, auto $7, deep $12 to $15 | https://exa.ai/pricing |
| Serper | 2,500 free queries on sign-up (one time, not monthly). From $1.00 per 1,000 ($50 for 50,000). Credits last 6 months | https://serper.dev |
| Claude web search tool | $10 per 1,000 searches plus normal token cost. Failed searches not billed | https://platform.claude.com/docs/en/about-claude/pricing |
| Claude web fetch tool | No extra charge. Only tokens of the fetched content | https://platform.claude.com/docs/en/about-claude/pricing |

## C. Free tiers

| Item | Value | Source link |
|---|---|---|
| Cloud Run free tier | Per month: 2M requests, 180,000 vCPU-seconds, 360,000 GiB-seconds, 1 GB egress from North America | https://docs.cloud.google.com/free/docs/free-cloud-features |
| Cloud Run Frankfurt | europe-west3 is in Tier 2 pricing. Whether the free tier covers Tier 2 regions: not confirmed (pricing page would not load in full) | https://docs.cloud.google.com/run/docs/locations |
| Neon free | $0, no card. 100 projects, 100 CU-hours and 1 GB storage per project. Scales to zero after 5 minutes. 5 GB transfer. Frankfurt (eu-central-1) offered | https://neon.com/pricing |
| Neon pgvector | Available on every plan, Free included | https://neon.com/docs/extensions/pgvector |
| Supabase free | 500 MB database, 1 GB files, 50,000 MAU. Pauses after 1 week of inactivity. 2 active projects. Frankfurt: not confirmed | https://supabase.com/pricing |
| Cloudflare R2 free | 10 GB-month, 1M Class A, 10M Class B operations. Egress free. Standard storage only | https://developers.cloudflare.com/r2/pricing/ |
| Google Cloud Storage free | 5 GB-months, 5,000 Class A, 50,000 Class B, 100 GB egress from North America. Only us-east1, us-west1, us-central1. Frankfurt is not included | https://docs.cloud.google.com/free/docs/free-cloud-features |
| GitHub Actions, free plan, private repos | $12 a month of compute (about 2,000 Linux minutes at $0.006), 500 MB artifacts, 10 GB cache. Blocked when used up | https://docs.github.com/en/billing/concepts/product-billing/github-actions |
| Render free web | 512 MB. Sleeps after 15 minutes idle, wakes in about a minute. 750 hours a month. Region list: not confirmed | https://render.com/docs/free |
| Render free Postgres | Expires 30 days after creation, deleted after 14 more days. 1 GB, no backups. Paid web from $7 a month | https://render.com/docs/free |
| Fly.io | No classic free tier. $1 credit without a card, then $5 usage a month with a card. Smallest machine $2.19 per 30 days, only in Ashburn or Secaucus on that page | https://docs.fly.io/about/pricing |
| Google sign-in by plain OpenID Connect | Page mentions no cost. Needs an OAuth client in a Cloud project. Consent-screen verification limits: not confirmed | https://developers.google.com/identity/openid-connect/openid-connect |
| Firebase Authentication / Identity Platform | 50,000 MAU free; SAML/OIDC providers 50 MAU free. Price above that: not confirmed (Google pricing page would not load) | https://firebase.google.com/pricing |

## D. Claude API prices (per million tokens)

Page: https://platform.claude.com/docs/en/about-claude/pricing. The page shows no date; I read it on 2026-11-26. Ids are from https://platform.claude.com/docs/en/models/overview.

| Item | Value | Source link |
|---|---|---|
| Ids | claude-haiku-5-5, claude-sonnet-5-5, claude-opus-5-5, claude-fable-5-2. All four match your expected ids | models overview page |
| Haiku 5.5 | Input $0.10, output $0.50 for prompts up to 100,000 tokens. Over 100,000: $0.50 and $2.50 | pricing page |
| Sonnet 5.5 | Input $2, output $10 | pricing page |
| Opus 5.5 | Input $4, output $20 | pricing page |
| Fable 5.2 | Input $8, output $40 | pricing page |
| Cache write 5 min / 1 hour | Haiku $0.125 / $0.20. Sonnet $2.50 / $4. Opus $5 / $8. Fable $10 / $16 | pricing page |
| Cache read | Haiku $0.01. Sonnet $0.10. Opus $0.20. Fable $0.20 | pricing page |
| Haiku 5.5 over 100,000 tokens, cache | Write 5 min $0.625, write 1 hour $1, read $0.05. Read again on 2026-11-26 for migration 0002, which added columns for them | pricing page |
| Opus 5.6, Sonnet 5.6 | The prices of Opus 5.5 and Sonnet 5.5, for the cache and by batch too. Shortest cached prefix 512 tokens. Read on 2026-12-25 for a customer's run | pricing page, https://platform.claude.com/docs/en/build-with-claude/prompt-caching |
| Parallel search | $5 for 1,000 searches in `basic`, up to 10 results each. Read on 2026-12-25 | https://docs.parallel.ai/getting-started/pricing |
| Batch discount | 50% off input and output. Stacks with caching. Not available with fast mode | pricing page |
| Other | Newer tokenizer gives about 30% more tokens than Sonnet 4.6 and older | pricing page |

## E. Screen libraries (licence from npm; date is the latest npm release)

| Item | Value | Source link |
|---|---|---|
| react-force-graph | MIT. 1.48.3, 2026-09-29 | https://www.npmjs.com/package/react-force-graph |
| react-force-graph-3d | MIT. 1.29.2, 2026-09-29 | https://www.npmjs.com/package/react-force-graph-3d |
| 3d-force-graph | MIT. 1.80.2, 2026-11-05 | https://www.npmjs.com/package/3d-force-graph |
| sigma.js | MIT. 4.0.6, 2026-11-10 | https://www.npmjs.com/package/sigma |
| cmdk | MIT. 1.1.1, 2025-03-14. FLAG: no release in 20 months | https://www.npmjs.com/package/cmdk |
| Uppy (@uppy/core) | MIT. 6.3.2, 2026-11-18 | https://www.npmjs.com/package/@uppy/core |
| tus-js-client | MIT. 4.3.1, 2025-01-16. FLAG: no release in 22 months | https://www.npmjs.com/package/tus-js-client |
| TanStack Router | MIT. 1.170.46, 2026-10-22 | https://www.npmjs.com/package/@tanstack/react-router |
| TanStack Query | MIT. 5.108.4, 2026-11-23 | https://www.npmjs.com/package/@tanstack/react-query |
| TanStack Table | MIT. 9.3.1, 2026-10-12 | https://www.npmjs.com/package/@tanstack/react-table |
| Hono | MIT. 4.13.22, 2026-11-25 | https://www.npmjs.com/package/hono |
| Base UI | The name in the stack page is old. @base-ui-components/react stopped at 1.0.0-rc.0 (2025-12-04). Current package is @base-ui/react 1.9.0, 2026-10-09, MIT | https://www.npmjs.com/package/@base-ui/react |
| Tailwind CSS | MIT. 4.3.5, 2026-11-06 | https://www.npmjs.com/package/tailwindcss |
| Not permissive | None found. All are MIT. Docling's model files have their own licences | |

## F. Recommendation

One free starting combination:

| Item | Value | Source link |
|---|---|---|
| Service host | Cloud Run. Limit: 2M requests, 180,000 vCPU-seconds a month. Catch: Frankfurt is Tier 2 and the free tier for it is not confirmed. Check the billing console before choosing the region. Cold starts | see C |
| Database | Neon free, Frankfurt, pgvector. Limit: 1 GB, 100 CU-hours a month. Catch: sleeps after 5 minutes idle. Supabase pauses after a week and has 500 MB. Render's database dies after 30 days | see C |
| File store | Cloudflare R2. Limit: 10 GB, free egress. Catch: not Google, a second account and a second bill later. GCS free is US regions only | see C |
| Sign-in | Plain Google OpenID Connect with an allow-list. No cost on the page. Catch: you write the session code. Identity Platform later | see C |
| Search | Brave Search API. Limit: about 1,000 searches a month free. Catch: the $5 versus $20 free credit claim disagrees on its own page. Back-up: Tavily 1,000 credits a month | see B |
| Models | Claude API on the team's key. Haiku 5.5 for sorting ($0.10 in, $0.50 out) keeps file sorting cheap. Catch: pay per use, no free tier | see D |

Picks in the stack page I would change:

1. Drop tus and tus-js-client. The library has had no release since January 2025, and 50 MB files do not need resumable upload. Use a plain multipart upload, or Uppy without tus.
2. Fix the Base UI name to @base-ui/react. The listed package is a year old. Also watch cmdk (no release since March 2025): keep it only if you accept a frozen library, or write the command bar on Base UI.

Also: for reading files, start with Docling only for PDFs that need layout or scans, and run MarkItDown for Office and HTML. This keeps the free machine light.
