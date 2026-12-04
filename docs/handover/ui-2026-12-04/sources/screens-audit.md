# The HQ screens: what we decided, where each stands

Written 3 Dec 2026, 9:50 PM Istanbul, by the thread "Audit the HQ screens against our plans", on Muhammed's words of 9:42 PM (set 1 of the whole-HQ preview refused: "this is not we planned and i agreed").

Read for it: `decisions.md` lines 1 to 746 (the 27 to 28 Nov session, whole), its 1 Dec and 3 Dec blocks, `product-as-decided.md`, `design-rules.md`, `master-plan.md`, `backlog.md`, `audit-list.md`, `critique-1.md`, the five specs, previews v4 and v5, the page structure drawing, the chat preview, the approved Ask preview, the refused set 1 with its critic, and the app's code on main (1613f6d).

Marks: **(H)** his own words. **(A)** shown to him, answered "rest is good" or the like. **(C)** Claude's call, never ruled. "D 111" is a line of `decisions.md`.

Stands: **Built** (in the real app), **Old** (in the app, in the old v5 shape), **Previewed** (only in a preview), **Missing** (nowhere).

## 1. The four things he named

| What | Decided | Stands |
|---|---|---|
| Phases for Brains | P0 Bulundu, P1 Görüşüldü, P2 Açıldı, P3 Yükleniyor, P4 Sınanıyor, P5 Çalışıyor (H: D 17 to 20, "ladder is good"). Number and word on our side, word only on theirs (C: D 460). Every Brain starts at P0; a draft is "not counted as phase or even brains" (H: D 163, 177). Outside Brains static until the handshake (H: D 543). | **Missing.** The app shows the old labels BİZİM, HEDEF, ADAY, MÜŞTERİ. Set 1 showed no phase anywhere. |
| The 3D dot cloud (the Map) | The Brain's main view. A dot is a thing, size is how much is known, brightness how sure, colour the area; a line is a proven relation that opens its proof; no centre; holes as empty outlines (A: D 111 to 121, 142). No dot cap, "vast galaxies", time on a button, "3d filtering and sorting ... if done correctly and meaningfully" (H: D 126, 127). Slow turn, new data popping in with its connections (H: D 78); slowly, never fast, stops on touch (H: 1 Dec 3:48 PM). Coloured areas and coloured connections are "easier to understand", "brain should be on the center and main look" (H: 27 Nov, onboarding look). | **Missing** in the new look. Only the old v5 cloud (refused as the look) and the still picture used in the company documents (`research-crew/template/brain3.py`). Set 1 had no Map; its page made Ask the home. |
| Agent teams always in sight | "i liked the shrinked agent bar maybe on hover or click it can open the details" (H: 26 Nov 10:11 PM). Our agents and theirs "in one simple area", each showing if it is working (H: D 161). "hover on agent strip should expand the strip to details and click pins it ... draggable and reshapable" (H: D 178). Agents live in teams, as flows (H: D 475, 476). "agents should also be stopped" (H: D 101). | **Missing.** The app and set 1 have one line of log text at the bottom. No squares, no teams, no expand, no stop. The specs pushed the strip to wave 6. |
| Top bars | Top bar with the places; inside a Brain a second bar with the Brain's own tabs: "this is better" (H: 26 Nov 9:07 PM). The places after the planning: Bugün, Beyinler, the agents tab, Geçmiş, Kurallar; your mark opens the account with Para (A: D 45, 64, 605). A health line on top of every Brain (A: D 62, 98). The Ask look he approved on 3 Dec 7:57 PM shows the top bar: Bugün, Beyinler, Ajanlar, Sıra, Kurallar. What he refused on 1 Dec 7:13 PM was the ask field on top, not the bar of places. | **Half built.** The app's top bar says Ana sayfa, Beyinler, Canlı. No second bar, no health line. Set 1 removed the bar of places and put a left menu (Sor, Kaynaklar, Ekle) on every page, which no ruling asks for. |

## 2. Every page

### The frame
| Part | Decided | Stands |
|---|---|---|
| One frame, different middles; no single template | H: D 76, 80, 98 | Built for Ask only |
| Ask as a panel on the right beside any page, growing into the Ask page; history on the left only there; no ask field on top | H: 1 Dec 7:39 PM tap | Ask page **Built**. Panel beside other pages: slot built, no other page to sit beside. Set 1 dropped the panel. |
| The chat must not disturb or overlap any other screen | H: 1 Dec 6:21 PM | Set 1 broke it (the chat's menu on every page) |
| Keys: map on `?`; no key hints printed on screen | H: D 77; 3 Dec 7:52 PM | Built |
| Three depths: glance, point, open; hover opens, click pins | H: D 100, 178 | Missing outside Ask |
| Our view and Their view of every Brain, one switch | H: D 161 | Missing |
| The Brain sees what you see; chat with it on a Needs-you card | H: D 99 | Missing |
| Nine other states (empty, loading, working ...) | A: D 620, 627 | Built for Ask; previewed for thing, source |
| Nothing grows forever (count first, pages of 50, group past 30) | H: D 432; A: D 433 | Previewed in set 1 |
| Plain Turkish; Beyin, Ajan, Ajan ekibi, HQ | H: D 542, 700 | Built on new screens; old screens partly English |
| Logo: the Frame mark with its yellow corner | H: 3 Dec 3:13, 3:48 PM | Built (PR 113) |

### Our places
| Page | Decided | Stands |
|---|---|---|
| **Bugün** (Today) | One screen, no scroll. Left: Sizi bekleyen (at most four cards) and Önerilen (at most three priced moves). Centre: the Brains on the ladder P0 to P5, each its own small slowly turning cloud, ours larger and apart. Under: three lines of what is newly known, and what runs (A: D 86, 98). Blocks, not rows; real values; never filled to look full (H: D 73). A block expands on hover (H: D 100). | **Missing** |
| **Beyinler** (Brains list) | Our Brain apart on top (H: 26 Nov). A line of phase counts is the filter; each phase shows its own facts; the small make-up bar; drafts and archive as counts (C, carried: D 449 to 451). "small brain looks" allowed here (H: D 140). | **Old.** A plain list with old states. |
| **Yeni Beyin** (open a Brain) | One panel that unfolds: a name, "Is this the one?", what we know, notes and leads, size and cost cap. Nothing starts on paste; a button for each step; a draft until started; one at a time (H: D 158, 162, 177). | **Old** form, not this panel |
| **Company card** | "general company tags", "each brain should carry this tag screen" (H: D 156); several tags per company (H: D 176); main links in it (H: D 268). One line at the top of the Brain, opens in full (C: D 166). | **Missing** |
| **Harita** (the Map) | See section 1. Also: the bar under it is legend and size chart, percent on hover (H: D 124); arrange by connection, time, area, sureness (A: D 133, 142); a list twin; a speed test first. | **Missing** |
| **Sor** (Ask) | The look of 3 Dec 7:57 PM (Çizgi, Archivo, one colour per document, the seven-point working sign, depth picker in the field). His 8:53 PM corrections (one-row field, one centred column, his question on the right, a plus for a new question). | **Built** (PRs 113 to 118). Not built: depth, Düzelt, file drop, ask-back taps. |
| **A thing** | Every name opens the same page: header, two lines of summary, key facts fixed per kind with holes shown, around it (a small map one step out), time line, facts by topic, open points (A: D 282, 309). | **Previewed** in set 1 (refused). Its "Açık" number tiles read as a dashboard. No small map. |
| **A fact** | A side panel: the sentence, state, two dates, proof with exact lines, made by, what rests on it, clash side by side, life line (A: D 283, 309) | **Previewed** in set 1 |
| **A source** | Original on the left, facts taken on the right, linked both ways; depth; yield; read again with the price first (A: D 285, 309) | **Previewed** in set 1 |
| **Kaynaklar** (Sources) | Shelves by where it came from; a bar on top that shows the make-up and is the filter; five looks: carrying the Brain, one proof only, idle, going old, trouble (A: D 408, 409, 416) | **Previewed** in set 1 without the bar and without the five looks |
| **Ekle** (putting things in) | "a button and a popup section for uploading ... a process bar, what it found, how it maps into brain" (H: D 201). One panel over the Map, left to right: what came in, what was understood, where it lands, with lines from each file to the areas it fed (A: D 206, 219). The Brain asks for files by its holes (A: D 194). | **Previewed** in set 1 as its own page, not over the Map, no mapping lines |
| **Fix by hand, merge, split** | Seven rules; fix where you see it; a person's fix wins (A: D 286 to 293, 309). Any text editable by hand, marked (H: D 581). | **Missing** |
| **Rapor** (the Report) | "this is what we found without your help, imagine what can we do with you" (H: D 239). Company card, "your Brain, first draft", the Map as hero, no trivia, frozen editions (H and C: D 240, 249). | **Missing** as a screen. The eleven-page company document exists as a PDF standard. |
| **Our read** | Tier A, B, C; six parts scored 0 to 5; each opens to reasoning and evidence; a person can overrule (H: D 252, 264, 269) | **Missing** |
| **Meetings** | Only we add them, any time, title optional; a transcript becomes six kinds of item; we change or approve; a confirmed meeting moves P0 to P1 (H: D 335, 358; A: D 336) | **Missing** |
| **Paylaş** (Share) | One click; guests sign in by e-mail code; a frozen edition; 20 questions; a link ends after 30 days (H: D 18, 240; A: D 431) | **Missing** |
| **Kontrol** (check-up) | Sizes and section diagrams "like github does for the repos ... but they should tell a story" (H: D 102). Verdict by fixed rules, six instruments, at most three priced moves (A: D 436 to 445). | **Missing** |
| **Brain settings and danger zone** | Danger zone asked by him (H: D 74); three levels Stop, Copy out, Destroy (A: D 92, 98) | **Missing** |
| **Geçmiş** (History) | "dates, hours and performers" (H: D 238). Four filters, six ready cuts, older time rolled up (A: D 521 to 529). | **Old** (the Live page) |
| **The agents tab and team pages** | "looks should be around teams"; a diagram of the team's workflow; teams on departments with the Brain in the middle (H: D 475 to 477, 493). Cards with details on the agents tab (H: D 417). Three pages: Work, Team, Case (A: point 10 of D 693, agreed D 701). Research is our first team (H: D 699). **The careful page design is owed:** "create an expert job on that but not now" (H: D 505, 583). | **Missing. Never designed.** |
| **Kurallar** (Rules) | Only the two founders change them; four locked rules (A: D 541) | **Missing** |
| **Para and the account** | Every Brain shows "its full cost for everything we do" (H: D 310). Editable by hand (H: D 581). Cloud and model use visible to both sides, our hours ours only (H: D 334). | **Missing** |
| **Database hand-over** | Six stations (A: D 391, 399, lightly read) | **Missing** |

### Their HQ
| Page | Decided | Stands |
|---|---|---|
| Guest account first, then "their actual hq with role based accounts" | H: D 217 | Missing |
| Their places: Sıradaki, Beyin, Ekipler, Sözleşmeler, Hesap; a place appears when its phase opens it | C, picks approved 28 Nov 8:52 PM (D 835) | Missing |
| Papers in their own place, the Brain answers on them | H: D 360 | Missing |
| The Path: day 0 to day 10 to week 12 | A: D 690, 835 | Missing |
| A team's cost hidden until it passed | H: D 400 | Missing |

## 3. Why set 1 missed
1. Its brief named only the five wave 2 specs. Those specs moved the Map, Today, the phases, the agent strip and the Brains list to waves 4 and 6 and drew none of them. So "the frame" was designed without the things the frame exists to hold.
2. A call in the frame spec, "until the Map is built the Ask page is home", turned the Brain into a chat page. The left history rail of Ask was then stretched over every page.
3. Nobody held one list of all pages with his words beside each. This file is that list. Every later design brief starts from it.

## 4. Claude's proposals (nothing built before his go)
See the thread message of 3 Dec, about 9:55 PM. In short: the top bar of places comes back, a Brain bar under it with the phase and the health line, one agent strip at the bottom with the teams as squares, the Map as every Brain's home in real 3D, Ask as approved, and the team pages designed with care as their own set.
