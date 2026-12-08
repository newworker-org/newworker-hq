# Pre-test: query patterns and Turkish sources (5 Dec 2026)

Scope: 12 hand findings per company (36 total), search results only (titles and snippets). 0 scrapes used. About 56 search queries in total: Firecrawl search 33, Parallel 12 (6 calls with 2 queries each), WebSearch 11. Budget was 120.
Tool order: Firecrawl first on most findings. Parallel and WebSearch were tried mainly where Firecrawl missed, and some findings were run only on Parallel or WebSearch (IDEMA B5, ADASTEC I1b, B1, B5, D1, H4). So "found by tool" below is first-found, not a fair head-to-head. This is not a vendor test.

Scoring: top = in the first 5 results of the first query. second = needed another query or another tool. no = not found.

Breaches of the brief, stated plainly:
- Person names went into 7 queries (the hand file's public officers): Akhan I2, Akhan P2, IDEMA P1 (two tools), ADASTEC I3, ADASTEC P3, and "WEPs" queries. Those finds are marked (name). A strict run should repeat them with the company name only.
- Two findings (Akhan B2 country split, IDEMA B4) took 5 queries across the three tools, over the cap of 3.
- LinkedIn and Instagram pages showed up inside some result lists. I did not open them or use them as evidence.

## Akhan Un

| Code | Finding (short) | Found? | Tool | Query that worked | Source |
|---|---|---|---|---|---|
| I1 | Trade registry no. 48346, MERSIS 0025110249600001, Sarıçam Adana | second query (first query gave only name and address) | Firecrawl | `Akhan Un Fabrikası ticaret sicil numarası MERSIS numarası kuruluş 2005 Adana` | https://akhanun.com.tr/images/item/Akhan_Taslak_Izahname.pdf ; address on https://kap.org.tr/tr/sirket-bilgileri/ozet/6188-akhan-un-fabrikasi-ve-tarim-urunleri-gida-sanayi-ticaret-a-s |
| I2 | Owners: Orhan İlhan about 14%, four others 13.2% | top (name) | Firecrawl | `Akhan Un ortaklık yapısı Orhan İlhan pay oranı halka açıklık oranı` | https://www.isyatirim.com.tr/tr-tr/analiz/hisse/Sayfalar/sirket-karti.aspx?hisse=AKHAN |
| I3 | Headcount (hand: 347 at 31 Mar 2026) | top, and newer: 457 at 30 Sep 2026 | Firecrawl | `Akhan Un personel sayısı çalışan sayısı 2026 faaliyet raporu` | https://akhanun.com.tr/images/item/akhan-un-30.09.2026-faaliyet-raporu.pdf |
| I4 | Mardin pasta plant, 33m EUR | top (114,432 t/yr came in the B1 query, AA) | Firecrawl | `Akhan Makarna Mardin Kızıltepe fabrika 33 milyon euro kapasite` | https://www.hergungazete.com/ekonomi/akhan-un-un-makarna-fabrikasi-yatirimi-191678 ; https://www.aa.com.tr/tr/ekonomi/akhan-un-yeni-tesisiyle-60-milyon-dolarlik-ihracat-geliri-saglayacak/3823095 |
| B1 | 28 flour types, Azim Un, Akhan Makarna | top | Firecrawl | `Akhan Un 28 çeşit un baklavalık böreklik Azim Un Akhan Makarna 22 çeşit` | https://akhanun.com.tr/ ; https://yatirimlar.com/haber/akhan-makarna-mardin-de-33-milyon-euroluk-yatirimla-kurdugu-fabrikanin-resmi-acilisini-yilin-ikinci-yarisinda-gerceklestirecek_251911 |
| B2 | 9M export 19% of revenue; country split UAE 32%, Syria 23% … | second query, partial: the 19% (1.9bn TL) found; country split not found by any tool (5 queries) | Firecrawl | `Akhan Un 2026 9 aylık hasılat EBITDA net kâr finansal sonuçlar` | https://akhanun.com.tr/images/item/akhan-un-30.09.2026-faaliyet-raporu.pdf |
| B3 | Foodist 2026 about 10m USD; Q4 order volume about 20m USD | second query (first query returned only the 60m USD export target) | Firecrawl | `Akhan Un Fabrikası KAP Foodist İstanbul 2026 sipariş milyon dolar` | https://piyasadetay.com/akhan-un-10-milyon-dolar-siparis-anlasma-2026/ ; https://yatirimci.ai/en/stock/akhan/news (KAP list) |
| D1 | Logo Tiger named in kariyer.net job posts | top for the post (24.06.2026 planning post); the words "Logo Tiger" were not in the snippet | Firecrawl | `Akhan Un Fabrikası ve Tarım Ürünleri iş ilanı Logo Tiger üretim planlama kariyer.net` | https://www.kariyer.net/is-ilani/akhan-un-fabrikasi-ve-tarim-urunleri-gida-sanayi-t-uretim-planlama-personeli-4472739 |
| D2 | 9M revenue 9,978m TL, EBITDA 797m, net 119m | top | Firecrawl | same as B2 | https://akhanun.com.tr/images/item/akhan-un-30.09.2026-faaliyet-raporu.pdf |
| H4 | Buyback from 1 Oct 2026 | top | Firecrawl | `Akhan Un geri alım payları 1 Ekim 2026 KAP pay geri alım programı` | https://kap.org.tr/tr/Bildirim/1691160 ; https://www.yenisafak.com/ekonomi/kap-haberleri/kap-akhan-un-fabrikasi-ve-tarim-urunleri-gida-sanayi-ticaret-as-akhan-paylarin-geri-alinmasina-iliskin-bildirim-5179267 |
| P2 | IR and SPK reporting manager (Emel Coşkun) | top (name) | Firecrawl | `Akhan Un yatırımcı ilişkileri yöneticisi Emel Coşkun SPK raporlama` | https://akhanun.com.tr/en/yatirimci-iliskileri/finansal-takvim |
| P3 | "Grup Bilgi Sistemleri Sorumlusu", no IT manager | no | Firecrawl, WebSearch tried | `Akhan Un Grup Bilgi Sistemleri Sorumlusu bilgi işlem departman` (gave the prospectus and unrelated university IT pages) | none |

Total Akhan Un: 11 of 12 found (8 top, 3 second query, 1 no). By tool (first found): Firecrawl 11, Parallel 0, WebSearch 0. Parallel and WebSearch were run on 2 findings each (B2, P3) and found no target. Side hits: Parallel found the JCR rating PDF (319 staff at FYE2025, ISO Second 500 rank 220 in 2024); WebSearch found a 2024 kariyer.net accounting post that names Logo Go.

## IDEMA

| Code | Finding (short) | Found? | Tool | Query that worked | Source |
|---|---|---|---|---|---|
| I1 | Printed legal name "IDEMA ULUSLARARASI DANIŞMANLIK KALKINMA YÖNETİMİ ARAŞTIRMA PROJE (VE) ORGANİZASYON ANONİM ŞİRKETİ" | top, but through aggregators, not the World Bank notice. Registry and tax numbers: not shown | Firecrawl | `IDEMA Uluslararası Danışmanlık Kalkınma Yönetimi Araştırma Proje Organizasyon Anonim Şirketi` | https://www.find.com.tr/Company/idemauluslararasidanismanlikkalkinmayonetimiarastirmaprojeveorganizasyonanonimsirketiankarasubesi |
| I2 | Founded 2011 by three development professionals | top (query contained "founded 2011") | Firecrawl | `IDEMA International Development Management Istanbul founded 2011 about co-founders` | https://idema.global/idema-about |
| I3 | 11-50 employees (WEPs) | top | Firecrawl | `IDEMA Danışmanlık WEPs signatory company size employees` | https://www.weps.org/company/idema-danismanlik |
| I4 | Offices Istanbul Ataşehir, Alexandria VA, Brussels … | top | Firecrawl | `IDEMA Global contact offices Istanbul Ataşehir İzmir Mersin Ankara Alexandria Brussels` | https://idema.global/contact |
| B2 | Funders: World Bank, EU, UNDP, UNICEF, corporate | top (project list page, counts not in snippet) | Firecrawl | `IDEMA Global projects World Bank UNDP UNICEF EU funded project list` | https://idema.global/projects |
| B3 | Urban Resilience Rapid Social Assessment, 32 FGDs, 1,125 surveys | top | Firecrawl, Parallel (numbers in excerpt) | `IDEMA Rapid Social Assessment of Urban Resilience World Bank focus group discussions pilot cities` | https://idema.global/project-detail/rapid-social-assessment-of-urban-resilience |
| B4 | Lost Jordan JV bid, World Bank notice OP00412656, USD 1.39M | no (5 queries, 3 tools; only unrelated Jordan Youth, Technology and Jobs pages and a different award notice) | none | n/a | none |
| B5 | Ghana consortium with Beyond Group and MDF | top | WebSearch | `IDEMA Ghana women and youth-led MSMEs UNDP Beyond Group MDF consortium needs assessment` | https://idema.global/project-detail/woman-and-youth-ghana |
| P1 | CEO "company's decision maker" (Güler Altınsoy) | second query: Firecrawl returned only LinkedIn, WebSearch found it (name) | WebSearch | `IDEMA Global Güler Altınsoy WEPs CEO decision maker IDEMA Danışmanlık` | https://www.weps.org/company/idema-danismanlik |
| D1 | Esri partner (ArcGIS use) | top (Firecrawl showed it in the I1 query; WebSearch confirmed with ArcGIS Survey123 text) | Firecrawl, WebSearch | `IDEMA Global Esri partner ArcGIS GIS socio-economic development Turkey` | https://www.esri.com/partners/idema-a2T5x000008DhdOEAS |
| H4 | UNICEF Child Map, 8 May 2026 | second query (Firecrawl returned open.unicef.org country pages; Parallel found it) | Parallel | `UNICEF Türkiye new Child Map child-centred local services Needs Map` | http://www.unicef.org/turkiye/en/press-releases/new-child-map-aims-strengthen-child-centred-local-services-t%C3%BCrkiye |
| D4 | KVKK Art. 6 as changed by law 7499 (2 Mar 2024) | top. Firecrawl gave law-firm notes; Parallel gave the law text on mevzuat.gov.tr | Firecrawl (secondary), Parallel (primary) | `mevzuat.gov.tr 6698 Kişisel Verilerin Korunması Kanunu madde 6 özel nitelikli` | https://www.mevzuat.gov.tr/mevzuatmetin/1.5.6698.htm |

Total IDEMA: 11 of 12 found (9 top, 2 second query, 1 no). By tool (first found): Firecrawl 8 (I1, I2, I3, I4, B2, B3, D1, D4 secondary), Parallel 3 (B3 text, D4 primary, H4), WebSearch 3 (B5, P1, D1 confirmed).

## ADASTEC

| Code | Finding (short) | Found? | Tool | Query that worked | Source |
|---|---|---|---|---|---|
| I1 | US parent, HQ East Lansing since Dec 2023 | top | Firecrawl | `ADASTEC Corp headquarters relocation East Lansing Michigan announcement` | https://www.adastec.com/announcements/adastec-corp-announces-strategic-relocation-of-headquarters-to-east-lansing |
| I1b | ADASTEC Teknoloji A.Ş., incorporated 8 Aug 2019, Ümraniye | top | Parallel | `ADASTEC Teknoloji A.Ş. Ümraniye Dudullu kuruluş` | https://www.find.com.tr/Company/adastecteknolojianonimsirketi ; https://www.emis.com/php/company-profile/TR/Adastec_Teknoloji_AS_en_16392684.html |
| I2 | Gür-Sel Turizm buys 2% (deal and talks) | top. The USD 3.06M figure appeared only in a LinkedIn snippet, so not counted | Firecrawl | `Gür-Sel Turizm ADASTEC yüzde 2 pay KAP otonom araç yazılım` | https://www.borsaningundemi.com/haber/gur-sel-turizm-hisseleri-fiyatinin-yuzde-15-uzerinde-satildi-1858432 ; https://hibya.com/gursel-turizmden-yeni-sirket-hissesi-alimi-gorusmesi-575296 |
| I3 | 75 staff, about 60 engineers | top (name; query contained "75") | Firecrawl | `ADASTEC employees 75 staff engineers Karsan autonomous bus interview CEO Peker` | https://www.sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan/ |
| I4 | Düsseldorf/NRW branch, Hanover first project | top | Firecrawl | `ADASTEC Düsseldorf NRW office automated driving Hanover` | https://nrwglobalbusiness.com/about-us/news/details/autonomous-driving-adastec-settles-in-nrw |
| B1 | flowride.ai platform: Drive, Cloud, Apps | top | Parallel | `ADASTEC flowride.ai SAE Level-4 automated driving software platform OEMs` | https://www.adastec.com/flowride-ai |
| B3a | Munich MINGA, rides from 17 Nov 2026 | top | Firecrawl | `ADASTEC MAN Munich MINGA automated bus passenger rides November 2026` | https://www.adastec.com/news-coverage/adastec-and-man-bring-automated-bus-rides-to-munich |
| B3b | Gothenburg tram crash 25 May 2026, test ended 8 Sep | top for the crash (Firecrawl); the end of the test and permit withdrawal only on the WebSearch query (second) | Firecrawl, WebSearch | `ADASTEC Göteborg Västtrafik linje 169 autonom buss avslutas spårvagn` ; `Västtrafik avslutar försök självkörande buss Göteborg linje 169 ADASTEC september 2026` | https://brusselssignal.eu/2026/05/tram-hits-self-driving-bus-on-first-day-of-passenger-service-in-gothenburg/ ; https://goteborgsnytt.se/samhalle/vasttrafik-avslutar-test-med-sjalvkorande-buss-i-centrala-goteborg-123649 |
| B5 | Karsan is the vehicle partner (since 2020/21) | top | Parallel | `Karsan ADASTEC level 4 autonomous e-ATAK cooperation` | https://www.karsan.com/en/press/current-news/karsans-autonomous-e-atak-set-to-be-the-first-autonomous-bus-in-europes-urban-line-en ; https://www.adastec.com/announcements/adastec-karsan-sign-agreement-with-itu |
| P3 | "CIO" per TheOrg (unverified aggregator) | second query: company-only query returned LinkedIn only; found with the person's name in the query (name) | WebSearch | `ADASTEC Corp TheOrg CIO Merih Öztaylan` | https://theorg.com/org/adastec-corp/person/merih-oztaylan |
| D1 | Autoware premium member | top | Parallel | `ADASTEC Autoware Foundation premium member` | https://autoware.org/autowareio/adastec ; https://autoware.org/about/members |
| H4 | UN ADS regulation adopted 24 Jun 2026 | top | Parallel | `UNECE WP.29 automated driving systems regulation adopted June 2026` | https://news.un.org/en/story/2026/06/1167797 ; https://unece.org/sustainable-development/press/unece-adopts-first-ever-global-rules-allowing-fully-autonomous |

Total ADASTEC: 12 of 12 found (11 top, 1 second query). By tool (first found): Firecrawl 6 (I1, I2, I3, I4, B3a, B3b), Parallel 5 (I1b, B1, B5, D1, H4), WebSearch 2 (B3b end, P3). Parallel and Firecrawl were not run on the same findings here, so these are not comparable.

## Totals

| | Found | Top | Second | No |
|---|---|---|---|---|
| Akhan Un | 11 / 12 | 8 | 3 | 1 (P3) |
| IDEMA | 11 / 12 | 9 | 2 | 1 (B4) |
| ADASTEC | 12 / 12 | 11 | 1 | 0 |
| All | 34 / 36 | 28 | 6 | 2 |

Per tool, findings where it was the first to reach the fact: Firecrawl search 25 (33 queries), Parallel 8 (12 queries), WebSearch 5 (11 queries). Sample is uneven by design: Firecrawl ran on 32 of 36 findings, Parallel on 17, WebSearch on 13. A found count is not a quality ranking.

## Turkish source list (domains that carried the found facts)

| Domain | Kind of fact | Query pattern that reached it |
|---|---|---|
| kap.org.tr | company page (address, mail), buyback notices, filings and PDF attachments | `<full name> pay geri alım programı KAP`; `<full name> KAP Bildirim <topic>`; company page appears for a plain full-name query |
| akhanun.com.tr (own investor files) | quarterly activity report (headcount, results, export share), 9M deck, prospectus (registry number, MERSIS), IR contact | `<full name> faaliyet raporu 2026 çalışan sayısı`; `<full name> ticaret sicil numarası MERSIS` (reached the prospectus) |
| isyatirim.com.tr | ownership table | `<name> ortaklık yapısı pay oranı halka açıklık` |
| kariyer.net | job posts: ERP names, tools, hiring dates | `<full legal name> iş ilanı <tool> <function> kariyer.net` (full legal name; short name or tool alone returned other companies) |
| tr.investing.com, yenisafak.com, gzt.com, paratic.com, piyasadetay.com, borsatek.com, yatirimci.ai | KAP notices reprinted: orders, buyback prices, results | `<name> <topic> KAP <month year>`; these mirrors rank above kap.org.tr for notice text |
| aa.com.tr, yatirimlar.com, hergungazete.com | management interview, plant size, product range | `<name> fabrika yatırım <capacity or EUR figure>` |
| jcrer.com.tr | rating report: staff at year end, ISO Second 500 rank, group structure | came as a side hit of `<name> yatırımcı sunumu` (Parallel) |
| find.com.tr, emis.com, mukellef.info, cbonds.com | legal name, incorporation date, address (no numbers without a paid login) | `<full legal name in capitals incl. Anonim Şirketi>` |
| mevzuat.gov.tr, kvkk.gov.tr | law text and regulator guides | `mevzuat.gov.tr 6698 madde 6` (a Turkish keyword query alone returned law-firm notes first) |
| idema.global | projects, about, contact | `IDEMA Global projects`, `IDEMA Global contact offices` (the word "Global" keeps IDEMIA and idema.com out) |
| weps.org | headcount band, CEO's self-description | `IDEMA Danışmanlık WEPs` |
| esri.com/partners, unicef.org/turkiye, izto.org.tr | partner status; press release; chamber note with project dates | `<name> Esri partner`; `UNICEF Türkiye <project> <partner>` |
| adastec.com, flowride.ai, karsan.com, autoware.org | product, deployments, partner pages | `<name> <product> <OEM>` |
| sustainable-bus.com, nrwglobalbusiness.com, electrive, brusselssignal.eu, goteborgsnytt.se, via.tt.se | interview (staff, strategy), office, incident reports | `<name> <city> <event>`; Swedish keywords (`Västtrafik avslutar`) reached Swedish outlets that English queries missed |
| borsaningundemi.com, hibya.com | investment into ADASTEC by a listed company | `<listed investor name> <target name> yüzde pay KAP` |
| theorg.com | org-chart role (unverified aggregator) | needed the person's name |
| unece.org, news.un.org | rule changes | `UNECE WP.29 <topic> <month year>` |

Not tried in this test: ticaretsicil.gov.tr / Ticaret Sicili Gazetesi, EKAP, ISO 500 lists, financialreports.eu. Registry numbers came from the company's own prospectus, not from a registry. The World Bank procurement notice that held IDEMA's legal name was not reached.

## Query patterns that worked

1. Company's full legal name in capitals plus the topic, for registries, job sites and KAP mirrors.
2. Topic in the language of the source: Turkish for KAP, kariyer.net and press; Swedish for the Gothenburg decision; English for the Munich and UNICEF items.
3. Document-type words that name the file: `faaliyet raporu`, `yatırımcı sunumu`, `izahname`, `ticaret sicil numarası MERSIS`. The own-PDF hit followed.
4. A figure or event in the query when the hand finding is a number (`33 milyon euro`, `1 Ekim 2026 pay geri alım`, `17 Kasım`). It surfaced the exact notice.
5. Brand plus a distinguishing word for ambiguous short names (`IDEMA Global`, `IDEMA Danışmanlık WEPs`).
6. Adding `site:`-like words (`mevzuat.gov.tr`) in the query text to pull the primary legal text.
7. A second tool as a second query: Parallel found the UNICEF release and law text where Firecrawl returned off-topic pages; WebSearch found the weps.org CEO line and the end of the Gothenburg test.

## Patterns that failed

1. Many proper nouns in one long query (`... BAE Suriye Slovenya Somali Filistin ...`): Firecrawl returned trade-statistics pages, WebSearch returned older analyst notes; the deck's country split was never found.
2. `IDEMA` alone or with `employees`: matched IDEMIA, idema.com (sports) and a US IDEMA. Only `Global` or `Danışmanlık WEPs` fixed it.
3. Role-title queries (`Grup Bilgi Sistemleri Sorumlusu`, `chief information officer`): returned university IT staff pages or LinkedIn. The title sits inside a PDF deck and is not indexed in snippets.
4. Person-name queries returned mostly LinkedIn (not used). Non-LinkedIn hits came only with the name plus a second site word (`WEPs`, `TheOrg`).
5. Tender-notice text (World Bank notice number, JV partner names): no tool surfaced the notice. Only the Jordan project's own pages came back.
6. Short keyword plus tool name (`iş ilanı Logo Tiger`): returned other companies' Logo Tiger posts unless the full legal name was in the query.
7. `ihracat pazarları yatırımcı sunumu` style queries find the deck's existence (KAP notice, TipRanks) but not its content; page text needs a fetch.

## Freshness (search newer than hand research)

- Akhan Un headcount: 457 at 30 Sep 2026 (9M activity report, akhanun.com.tr) against hand 347 at 31 Mar 2026 (hand note: 319 at 31 Dec 2025, which JCR's April 2026 report also gives).
- Akhan Un net profit: KAP headline of 9 Nov 2026 shows 71,347,262 TL (parent) against the deck's 119m TL, as the hand file already notes. A WebSearch snippet (borsatek.com) reads 119.5m as the period profit and 71.3m as the parent's share. Not checked on the report itself.
- Akhan Un buyback: snippets show 22.78 to 23.00 TL on 26 Nov 2026 and 31.92 to 34.72 TL on 2 Nov 2026, both above the 21.50 TL IPO price. The hand file says the buyback runs "below IPO price". Needs a check against the notices.
- Akhan Un ownership: the prospectus and IPO-time news give Orhan İlhan 17.5%; the hand file and İş Yatırım give 13.99% at 31 Mar 2026. Different dates, both real.
- Akhan Un new items after the hand file's 22 Nov 2026 date: 9M investor presentation notice on KAP (16 Nov 2026), a food engineer job post (3 Dec 2026), fintables market data (25 Nov 2026), a buyback notice for 26 Nov 2026.
- IDEMA UNICEF Child Map: the hand file has the İzmir launch of 8 May 2026. Search also found the Ankara launch of 1 Sep 2026 and a chamber note that dates the ACAR project 28 Apr 2025 to 31 Jan 2027, target 10,000 children.
- ADASTEC Gothenburg: hand has the 8 Sep 2026 end. Search adds: trial ran about 8 months, 13.8m of a 20m SEK budget spent (hurbra.se snippet).
- ADASTEC headcount: EMIS shows 75 employees for 2025, the same figure the hand file has from March 2023. Staff 75 is therefore not a new count.
- ADASTEC: a Paris line 393 result (3,000+ km, 98% without intervention, six months) is on adastec.com and not in the hand file.
