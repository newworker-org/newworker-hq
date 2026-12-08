# W1: web search provider for Araştırma

Read on 5 Dec 2026 on each provider's own page (addresses in the table notes). Volume assumed: 50 rounds x 30 to 60 queries = 1,500 to 3,000 queries a month (about 2,250 mid).

No live Turkish test was run. Every candidate needs a sign-up and card or key (Parallel's free "Launch" tier needs no account but I could not call it from here). So "Turkish quality" below is a judgement, not a measurement. It must be tested before the build is fixed.

## Table

| Provider | Turkish quality | Terms: store results, AI use | Price per 1,000; monthly at our volume | Data and retention | Limits |
|---|---|---|---|---|---|
| **Serper** (Google results) | Best expected: it is Google's index, strongest for Turkish sites, KAP, gazette, news. Not tested. | Terms say nothing on caching or AI (only: do not mirror the material as-is, keep notices). Silence, not permission. https://serper.dev/terms | $1.00 per 1k on the $50 pack (50k credits, valid 6 months), cheaper in bigger packs. 1.5k to 3k queries = $1.5 to $3 a month; one $50 pack lasts about 2 years of use but credits expire at 6 months, so about $100 a year. https://serper.dev/ | Terms do not say where data is processed or kept; no no-retention option listed. UK-law terms. | 50 QPS on the smallest pack. 2,500 free queries on sign-up. Country, language and date filters: not checked on a page today. |
| **Brave Search API** | Own independent index. Turkish coverage not verified; Turkish is not mentioned on the API page. | Standard plan forbids storing or caching results and forbids using them to train, evaluate or improve AI (terms s.3(b)(i), 3(b)(xiii)). Storage rights only on a "custom plan" via sales. https://api-dashboard.search.brave.com/documentation/resources/terms-of-service and https://brave.com/search/api/ | $5 per 1k (Search). 1.5k to 3k = $7.50 to $15, less the monthly free credit ($5 stated on plan; header says up to $20). No minimum. Custom plan: price not public. | "Architectural" zero data retention stated on the page. Region of processing not stated. | 50 QPS. Freshness filter shown (LLM Context). `country` and `search_lang` parameters. |
| **Exa** | Neural search; strong for finding company pages, weaker as a news and registry finder (my judgement). Turkish not verified. | Terms (PDF at exa.ai/terms-of-service) give Exa a perpetual licence to your input and output; I found no ban on storing results, but the text is consumer-style and unclear. Must be confirmed in writing. | Lite $4, Auto $7 per 1k. 1.5k to 3k = $6 to $21. $10 free credit a month. No minimum. https://exa.ai/pricing | Zero data retention only on Growth and Enterprise plans (https://docs.exa.ai/reference/zero-data-retention). Region not stated. Growth plan price not read. | Growth: 50 QPS. Starter and Developer limits not stated. |
| **Tavily** | Built for AI agents; Turkish not verified; results are rewritten summaries. | Terms let Tavily and its AI vendors use and retain your queries to train AI models (s.6.5). Bad for a client-facing research tool. No caching clause. https://www.tavily.com/terms | $0.008 a credit, basic search 1 credit, advanced 2. About $8 per 1k basic. 1.5k to 3k = $12 to $24. Project plan $30 a month for 4,000 credits. https://www.tavily.com/pricing | No region stated. No retention period. Queries used for training. | Numeric limits not shown. |
| **SerpAPI** (Google results) | Same Google quality as Serper. | Terms not read. "US Legal Shield" (up to $2M cover for scraping) only from the $150 plan. | Plans: $75 a month for 5,000 searches (Developer), $150 for 15,000 (with Legal Shield). Our volume = $75 a month minimum. $25 for 1,000 is too small. 25 to 50 times Serper's cost. https://serpapi.com/pricing | ZeroTrace only on Cloud plans. | 1,000 searches an hour on $75 plan. |
| **Parallel Search** | Not verified. | Forbids reusing outputs of earlier queries and storing them for later use; forbids building databases from them (customer terms s.2(b), 2(c)(xi)). Parallel may train on your input. https://parallel.ai/customer-terms | $1 per 1k (Turbo), $5 (Basic). 1.5k to 3k = $1.5 to $15. No subscription. https://parallel.ai/pricing | No region stated; perpetual licence to your input. | 600 requests a minute. |
| **Google Programmable Search** | n/a | n/a | Closed to new customers; existing ones must move by 1 Jan 2027. https://developers.google.com/custom-search/v1/overview | | Not an option. |
| **Bing Search API** | n/a | n/a | Retired 11 Aug 2025. Microsoft points to "Grounding with Bing" inside Azure AI Agents, which returns model answers, not raw result lists. https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement (found by search; page itself not fetched). Not usable for us. | | |

Also seen, not checked on own page: Firecrawl search (credit plans, search is 2 credits per 10 results, per Parallel's marketing page, so treat as unconfirmed).

## Pick and runner-up

**Pick: Serper.**
- Google's index is the most likely to find Turkish company sites, KAP and gazette notices and sector press, and German and English too. Its Turkish results should be tested first.
- Cheapest by far: about $2 to $3 a month of use, $50 minimum purchase, no subscription.
- Its terms do not ban storing or AI use. Silence is not a licence, so we ask Serper by email to confirm in writing that we may store titles, addresses and snippets and give them to an AI model.

**Runner-up: Brave Search API on a custom plan.**
- Its own index (no Google scraping), a stated zero-data-retention design, and storage rights exist, but only through sales.
- Standard plan terms forbid exactly what we want (storing, AI use), so we must not start on it.
- $5 per 1k, about $7.50 to $15 a month on the standard rate; the custom price is unknown.

## Risks

- Serper returns Google results by scraping. Google could object; Serper's own terms are short and under UK law; they could change or the company could stop. Keep the search call behind one small module so we can swap.
- Serper does not say where it processes data and offers no no-retention option. Our queries name target companies. For clients who care this may not pass; Brave (custom) or Exa Growth would then be the route.
- No live Turkish test was done. Run the five-query test on Serper's 2,500 free queries and on Brave before signing anything.
- Credits on Serper expire after 6 months.
- Brave page contradicts itself on free credit ($5 or $20). Prices change; recheck on the day of purchase.
- Exa and Parallel terms say they may train on our queries. Tavily too.
- Serper's country, language and date-range parameters were not confirmed on a page today; check its docs before the build.
