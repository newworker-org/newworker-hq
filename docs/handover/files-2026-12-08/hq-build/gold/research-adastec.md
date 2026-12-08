# ADASTEC · research gold v0
Address: https://www.adastec.com/
Hand research files: /mnt/project-files/adastec/research/A-company.md; B-product-stack.md; C-deployments.md; D-rules-approvals.md; F-pain-map.md; I-own-words.md; (context: 00-brief.md; /mnt/project-files/adastec/HANDOFF.md)

Note on the question list: questions-company.yaml holds 25 company questions (I1-I4, B1-B5, P1-P4, D1-D4, H1-H4, F1-F4) and 15 "own" questions (M, R, O, D, C, Y, L) that are about newworker itself. Only the 25 company questions apply to a researched company. Marks: [S] = hand file read it on a page, [I] = hand file's own inference, [?] = hand file says unknown.

## Findings by question
### I1 Legal entity
- ADASTEC Corp. (US parent), founded 2018 in California; HQ East Lansing, Michigan since Dec 2023 [S] · source: https://www.adastec.com/announcements/adastec-corp-announces-strategic-relocation-of-headquarters-to-east-lansing · date: 20 Dec 2023
- ADASTEC Teknoloji A.Ş. (Turkey), incorporated 8 Aug 2019; address Teknopark Binası D:108 No:8, Dudullu OSB, Ümraniye, 34775 (address from an aggregator); share capital, trade registry number and Gazette notices not found · source: EMIS snippet (aggregator); I-own-words.md (aggregator/Justia snippet) · date: 8 Aug 2019
- Dutch and Swedish offices are 100% owned by the US entity [S] · source: https://sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan · date: 23 Mar 2023
- EU/US trademark "ADASTEC" owned by the Turkish entity, US reg. 7741390 · source: Justia snippet via I-own-words.md · date: 1 Apr 2025
### I2 Age and owner
- Founded 2018; five co-founders in 2023 [S] · source: https://business-review.eu/?p=247830; https://actmedia.eu/companies/adastec-a-software-developer-for-autonomous-buses-opens-through-seedblink-a-funding-round-for-romanian-individual-investors/103747 · date: 22 and 28 Jun 2023
- Gür-Sel Turizm (listed, GRSEL) bought 2% for $3.06M, about $153M implied valuation (valuation figure from a search summary of a secondary report) · source: https://www.borsagundem.com.tr/gur-sel-turizm-abdli-otonom-arac-yazilim-sirketi-adastece-ortak-oldu; KAP notice 1424708 (PDF unreadable) · date: 11 Jul 2025 (talks disclosed 14 Apr 2025)
- SeedBlink round open to retail investors at $150M valuation, amount raised not stated · source: https://business-review.eu/?p=247830 · date: Jun 2023
- Karsan is a vehicle partner, not an owner: no source shows Karsan or Kıraça holding shares [S absence] · source: A-company.md (KAP search found only Gür-Sel filings) · date: 1 Dec 2026
- Aggregator funding totals ($2.8M to $3.8M; "over $10M") disagree with each other and with the $3.06M cheque for 2%; hand file treats them as unreliable · source: Dealroom, CB Insights, VCBacked, IDTechEx snippets
- Co-founders (kişisel): Dr Ali Ufuk Peker (CEO), Dr Kerem Par (CTO), Atalay Taşkoparan, Murat Emre Duman (COO), Kamil Güçlü · source: A-company.md (mixed: michiganbusiness.org 7 Feb 2022; iletisim.gov.tr 1 Feb 2021; aggregators)
### I3 Headcount
- 75 staff, about 60 in engineering · source: https://sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan; https://business-review.eu/?p=247830 · date: Mar and Jun 2023
- TheOrg shows 117 (page marked Unverified, undated); hand file does not trust it · source: https://theorg.com/org/adastec-corp
- Oct to Nov 2026 job posts show active engineering hiring in Istanbul (CI/CD, DevOps posted 18 Nov 2026, planning and control, ML perception, simulation) · source: freehire.me snippets (aggregator) · date: Oct-Nov 2026
### I4 Offices
- East Lansing, Michigan (HQ); Helmond, Netherlands; Düsseldorf, Germany (branch, first project Hanover); Istanbul Ümraniye (R&D office opened 2019) · source: https://www.adastec.com/ ; https://nrwglobalbusiness.com/about-us/news/details/autonomous-driving-adastec-settles-in-nrw ; https://www.adastec.com/announcements/r-d-office-in-istanbul · date: 11 Jun 2025; 12 Aug 2019
- Test center at Bilişim Vadisi (Gebze); R&D center at Boğaziçi University BÜDOTEK Technopark (per the minister) · source: https://www.trthaber.com/haber/bilim-teknoloji/turkiyenin-ulasimdaki-milli-gururu-adastec-871468.html · date: 3 Aug 2024
- Sweden branch (early 2023) is not on the current office list · source: sustainable-bus.com 23 Mar 2023; adastec.com
### B1 What they sell
- flowride.ai, "SAE Level-4 Automated Driving Software Platform" for OEMs; parts: Drive (automation stack, HMI, connector), Cloud (open API, storage, data sharing), Apps (remote management, command and control, passenger app, analytics), plus Central Control · source: https://www.adastec.com/ · date: read 1 Dec 2026
- Sold through OEMs: bus comes factory-fitted with sensors and flowride.ai; first vehicle Karsan Autonomous e-ATAK (8 m, full size electric). Licence vs service vs hardware split not found · source: heise (via B-product-stack.md); adastec.com
- Peker: "ADASTEC also only focuses on the automation of transit buses, and we are not looking to expand into any other markets." · source: https://sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan · date: 23 Mar 2023
### B2 Who pays
- Mostly public money and operators, not open tenders: German federal (albus EUR 3.7M then about EUR 2.7M; MINGA about EUR 13M), Arbon about CHF 4M, Georgia GTEA USD 1.75M (Atlanta), NPS USD 250k, Michigan MEDC USD 100k (2020), Vinnova SEK 500k, EU metaCCAZE · source: C-deployments.md (michiganbusiness.org 7 Feb 2022; hannover.de press release; masstransitmag.com 11 Jun 2026; vinnova.se)
- Pattern: ADASTEC supplies L4 software and sensors, Karsan builds the bus, a local operator drives it (Vy, Arriva, Beep, ÜSTRA, RET/DAM); ADASTEC rarely sells to a transit agency itself [S/I] · source: C-deployments.md
- Revenue: none published; only 2023 pipeline claims ($32M pipeline, $7M under contract) · source: https://business-review.eu/?p=247830 · date: 22 Jun 2023
### B3 Big contracts
- Munich MINGA: City of Munich leads 16 partners, about EUR 13M federal money to mid-2027, MAN Lion's City 12 E; ADASTEC replaced Mobileye as driving partner; passenger rides from 17 Nov 2026, 2,000+ pre-registered · source: https://www.adastec.com/news-coverage/adastec-and-man-bring-automated-bus-rides-to-munich ; electrive 24 Apr 2026 · date: 3 Nov 2026
- Atlanta ATL Spoke: 4 Karsan e-JEST, 12 months, USD 1.75M grant, Beep operates · source: https://www.adastec.com/news-coverage/karsan-autonomous-e-jest-automated-by-adastec-begins-public-operations-in-atlanta · date: 10 Jun 2026
- Stavanger: no-safety-driver regular service approved by Statens vegvesen (Vy Buss, Kolumbus) · source: electrive 4 May 2026; sustainable-bus.com 14 Apr 2026
- Burgdorf/Hannover "albus": phase 1 budget EUR 6.3M (58% federal), about 1,200 test rides · source: hannover.de press release 2026
- Arbon (Switzerland): about 15,000 passengers in year one, 4,000 trips, 96% autonomous · source: C-deployments.md (ASTRA overview; local reports)
- Failure: Gothenburg line 169, tram hit the braking bus on 25 May 2026; Västtrafik ended the test 8 Sep 2026; permit revoked · source: via.tt.se Västtrafik release 8 Sep 2026; electrive 27 May 2026
- Own claims: "over 150,000 km ... 60,000 passengers" (Nov 2025); "deployed in 34 cities" (Munich page, autumn 2026); "over 100,000 passengers in 12 countries" (Efteling release Aug 2026) · source: https://www.adastec.com/news
### B4 Win rate
- — not found by hand (hand file C notes: no TED or EKAP notice for ADASTEC software found by web search; deals start as grant-backed consortia and pilots)
### B5 Partners
- Vehicle and OEM: Karsan (co-development since 2020/21), MAN (Munich), Custom Denning (Australia), VMC (USA) · source: https://www.karsan.com/en/press/current-news/karsans-level-4-driverless-bus-autonomous-atak-electric-will-be-developed-in-cooperation-with-adastec-to-be-used-at-itu ; business-review.eu 22 Jun 2023 · date: 4 Jun 2021
- Operators and consortium: Beep, Vy Buss, Arriva, ÜSTRA, Kolumbus, Eurobus, DAM Shuttles, RET, MVG/SWM, TUM, Univ. Stuttgart; fleet layer Applied Autonomy (xFlow) · source: C-deployments.md; adastec.com news pages
- Site partner logos: Guident, ACES Mobility, Dutch Automated Mobility, AECOM, Applied Autonomy, UITP, Planet M, Ouster, NVIDIA, AWS, Autoware (premium member) · source: https://www.adastec.com/
- Exclusivity with Karsan ended (only Karsan in Mar 2023; others by Jun 2023) · source: A-company.md
### P1 Who decides
- Hand file names leadership likely in a meeting (kişisel): Dr Ali Ufuk Peker CEO; Dr Kerem Par CTO; Atalay Taşkoparan ("Chief Commercial Officer" on ADASTEC's own Munich page, CPO/CMO elsewhere); Murat Emre Duman COO; Kamil Güçlü (Chairman per 2021 Erdoğan release); Cemre Kavvasoğlu North America Product Management Director · source: A-company.md; I-own-words.md; https://www.adastec.com/news-coverage/adastec-and-man-bring-automated-bus-rides-to-munich · date: Oct/Nov 2026
- Who approves a purchase like ours: hand file does not say. — (hand file gives none)
### P2 Who hurts
- [I] Engineers in the QnA subteam of Perception and Prediction ("Manage issues from buses on the road") and test and verification engineers (ISO 26262 / 21448 traceability, Safety Case evidence) · source: https://app.qureos.com/jobs/software-engineer-1758796408220 ; https://app.qureos.com/jobs/test-verification-engineer-1760614392555 · date: about Sep/Oct 2025 (inferred from ids)
### P3 Who runs IT
- Merih Öztaylan "CIO" per TheOrg (kişisel; unverified aggregator) · source: https://theorg.com/org/adastec-corp
- No IT lead named by ADASTEC itself; ISMS security policy (POL.01 BGYS) published in the site footer · source: https://www.adastec.com/ footer PDFs
### P4 Champion
- — not found by hand (hand file offers no champion; F-pain-map notes engineers will challenge generic claims, and the Beep COO quote as a partner-side voice: "Individual AVs can safely drive themselves, but they are not capable of managing a network of AVs collectively." https://www.adastec.com/ 10 Jun 2026)
### D1 Where work lives
- Stack: ROS, C++, Python, CARLA, OpenSCENARIO; Autoware premium member (use in product is [I]) · source: https://app.qureos.com/jobs/software-engineer-1758796408220 ; https://autoware.org/autowareio/adastec/ (snippet)
- Issues from buses go through a "QnA@PnP pipeline"; "collaborative issue-tracking platforms" not named; no Jira, Confluence, GitLab, Polarion, Google Workspace or Microsoft 365 found · source: B-product-stack.md
- Remote fleet supervision in Norway is by partner Applied Autonomy xFlow; ADASTEC Central Control exists · source: Sustainable Bus 14 Apr 2026; adastec.com
### D2 How much
- No kilometre, hour or passenger figures on the deployments page (12 listed; hand master table has 23 rows) · source: https://www.adastec.com/automated-bus-global-deployments
- Safety case page counts: not found; only weak effort multipliers (ASIL D about 10x a plain function) · source: https://www.solcept.ch/en/blog/effort-functional-safety (weak)
- Own claim: over 150,000 km on open public roads, 60,000 passengers (Nov 2025) · source: adastec.com news
### D3 How messy
- Public numbers contradict: speed 35 mph (site) vs 50 km/h (Ouster) vs 40 km/h (Stavanger); Tampere 5.5 km/17 stops (Karsan) vs 10.5 km/19 stops (ADASTEC); Paris 4.5 km vs 8.5 km; Sleeping Bear 7.4 mi vs 4.1 mi; deployments "over 12 in 11 countries" (Aug 2025) vs "34 cities" (autumn 2026) · source: B-product-stack.md; C-deployments.md; I-own-words.md
- HQ named San Francisco, Detroit, Ann Arbor, East Lansing in different sources · source: A-company.md
### D4 Sensitive data
- ADASTEC publishes an ISMS security policy and KVKK/GDPR notices · source: https://www.adastec.com/ footer PDFs
- New UN ADS rule asks for an audited safety management system and a data storage system for safety-relevant data; rules touch each deployment's safety case · source: https://news.un.org/feed/view/en/story/2026/06/1167797 · date: 24 Jun 2026
- No ISO 26262, ISO 21434, TISAX, ISO 27001 or type approval mentioned on their site [S absence] · source: D-rules-approvals.md · date: 1 Dec 2026
### H1 Lost time
- [I] ranked pains (scores are the hand file's judgment, no hours measured): per-city/country approval paperwork 19/20; safety case evidence kept consistent with changing software 18; field issue and incident loop 17; requirements and test traceability 15 · source: F-pain-map.md
- [S] Peker: "Every country has its own specific requirements and style"; "each deployment has its own permissions" · source: https://sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan · date: 23 Mar 2023
- [S] Peker: "We solve all problems overnight so operations can start again in the morning." · same source
### H2 Tried before
- Remote fleet layer bought from a partner (Applied Autonomy xFlow) rather than built; no public statement about internal knowledge tools or AI use found · source: B-product-stack.md; Sustainable Bus 14 Apr 2026
### H3 Cost of a miss
- Gothenburg: braked, tram hit it on the first passenger day (25 May 2026); Västtrafik: central Gothenburg "too complex for the technology in its current form"; permit revoked · source: via.tt.se Västtrafik release; electrive 27 May 2026 · date: 8 Sep 2026
- Peker: break-even at about 200 buses; a workable use case needs "between 50 and 100 million" investment shared with OEMs · source: https://sustainable-bus.com/news/adastec-interview-ceo-ali-ufuk-peker-automated-bus-karsan · date: 23 Mar 2023
- Cost of a missed document: no figure found (hand file says do not quote a number as ADASTEC's cost) · source: F-pain-map.md
### H4 Why now
- Rules moved in 2026: EU Implementing Reg. 2026/481 (4 Mar 2026); UNECE WP.29 first ADS regulation and GTR (24 Jun 2026); NHTSA withdrew AV STEP (Jun 2026) · source: https://eur-lex.europa.eu/eli/reg_impl/2026/481/oj ; https://news.un.org/feed/view/en/story/2026/06/1167797
- Footprint grew: Norway driver-out (spring 2026), Atlanta (Jun 2026), Efteling (Aug 2026), Munich rides from 17 Nov 2026; Karsan targets type approval for 2027 · source: adastec.com news; sustainable-bus.com 14 Apr 2026
- Gür-Sel (listed bus operator group) took 2% to become a "digital bus operator" · source: borsagundem.com.tr · date: 11 Jul 2025
### F1 Brain size
- — not found by hand
### F2 First workers
- [I] four agent teams proposed by the lead from public material: permit pack, rule-change watch, field-issue loop, release impact; the lead says nobody at ADASTEC said these are their pains · source: /mnt/project-files/adastec/HANDOFF.md section 4 point 2; F-pain-map.md
- Hand file says do NOT promise code, perception, planning, simulation or log-analysis tooling · source: F-pain-map.md
### F3 Price band
- — not found by hand
### F4 How to win
- [I] They are engineers who test every claim and can say they build agents with Markdown skills; weak spot for the pitch is anything generic · source: 00-brief.md; A-company.md
- Lead's reading: tie every idea to a source; give performance numbers; confident, not hedged · source: /mnt/project-files/adastec/HANDOFF.md section 4
- Questions to ask in the meeting (e.g. which team carries approval paperwork per deployment; what leaves with an engineer who moves on) · source: A-company.md section 6

## Notable points (what a sales person must know at one glance)
- US company (East Lansing, MI) with Turkish founders and a Turkish R&D entity in Ümraniye; sells flowride.ai, a Level 4 automated driving software platform, to OEMs for full-size transit buses only.
- Vehicle partner Karsan (not an owner); MAN now second OEM (Munich, from 17 Nov 2026); Beep operates Atlanta.
- Only hard price signal: Gür-Sel Turizm (GRSEL) bought 2% for $3.06M on 11 Jul 2025, about $153M implied value; no revenue published.
- Deployments: 23 rows in the hand table; Stavanger runs without a safety driver (spring 2026); Gothenburg ended 8 Sep 2026 after a tram collision and the permit was revoked.
- Money is mostly public grants and consortia (German federal, Swiss, Georgia, EU), not open tenders.
- Rules changed in 2026 (EU 2026/481, UNECE ADS regulation), so every safety case and permit file is a change event; one permit file per site per country.
- Main pain by the hand file's ranking [I]: per-city approval paperwork, safety case evidence, field-issue loop.
- Karsan CEO changed between Jun and Aug 2026 (Okan Baş to Utku Ayyarkın); team is roughly 100% engineers.

## Things the hand research says it could NOT find
- Revenue, capital, trade registry/MERSIS number, Gazette notices of the Turkish entity; current headcount; how much was raised and by whom.
- Any ISO 26262 / 21434 / ISO 27001 / TISAX / type-approval certificate held.
- Document, ticket, code or requirements tools (Jira, Confluence, Polarion etc.); compute hardware; map type; teleoperation.
- Safety case size; hours or cost of paperwork; any internal pain in ADASTEC's own words; licence vs service vs hardware pricing.
- Public code, patents, papers (a 2025 IEEE MOST paper on the MSU deployment was found); career page; talk transcripts; anything from Kamil Güçlü in his own words.
- TED/EKAP tender notices naming ADASTEC; status of Efteling, Altamonte Springs, Tampere line 301 link, Arlanda follow-on.

## Counts
found: 21 of 25 company questions answered (the other 4 are "— not found by hand"; 15 own-questions not applicable) · sources cited: 61 distinct (counted as distinct source strings in this file)
