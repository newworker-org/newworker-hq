# Research flow: options and pick (5 Dec 2026, thread "Continue the HQ v1 build")

Proposed to esad 5 Dec 2026 ~11:58 PM Istanbul. NOT ruled yet: waits on his word and a 2-day bake-off.

## Pick
- Search: Serper (Google results, ~1 USD / 1k; terms silent on storing and AI use: ask for a written yes). Fallback: Claude server web_search inside our money wrapper (10 USD / 1k + tokens; keep title and URL, fetch with our fetcher; fits C5).
- Fetch: our W2 fetcher (stdlib, EU install, safety rules). Rendering browser (Cloudflare Browser Rendering, own account, ~0.09 USD per browser hour) only if the bake-off shows misses; that changes C5.
- Extract: W2 stdlib extractor. Trafilatura: check its licence (older releases GPL-3.0) and the lxml/openpyxl issue before any switch.
- Turkish source list tried before open search: KAP, Ticaret Sicili Gazetesi, ISO 500, EKAP, kariyer.net job posts. No official open KAP API found (third-party financialreports.eu exists, not checked).
- Not as engine: Firecrawl (AGPL self-host, cloud-only features, region unclear; fine for our own threads), Parallel (terms forbid storing outputs), Tavily (trains on queries), deep-research APIs (lose per-fact sources and gap-aware rounds).
- Cost: search ~0.02 USD (light) to ~0.12 USD (deep) per round on Serper; model reading is the real cost. No contract change.

## Live test, 5 Dec (Akhan Un; ADASTEC and IDEMA not run)
- Parallel: headcount 376 at 30 Jun 2026 (newer than hand research's 347 at 31 Mar), H1 report PDF, Bühler story; no job posts.
- Firecrawl search: "ihracat pazarları yatırımcı sunumu 9 aylık 2026" found the 9M deck with the export split; "çalışan sayısı" gave KAP and finance pages only; "iş ilanı Logo Tiger" returned tiger logos.
- Lesson: a "newest filing first" rule in the research card; keyword queries need the company's full name.

## Bake-off plan (2 days, needs a Serper key)
Day 1: the 25 company questions on ADASTEC, IDEMA, Akhan Un; Serper, Claude web_search, Firecrawl search as yardstick; score hand findings found in the top 10.
Day 2: fetch the found pages with W2 vs Firecrawl scrape; compare extracted text on gold pages incl. PDFs; set the numbers for the 80% research gate.
