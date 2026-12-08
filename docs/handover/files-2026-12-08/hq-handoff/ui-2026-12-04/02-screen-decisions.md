# The HQ screens: the decision set

State of 4 December 2026, 6:45 PM Istanbul. This is the list of record for the new session. It joins the audit of 3 Dec (`sources/screens-audit.md`, every page with the older rulings) with everything he said after it (`03-his-words.md`).

Marks:
- **RULED**: his own words or his tap. Do not change without him.
- **SHOWN**: drawn in a preview he approved as a whole, without a word on this point. Treat as agreed, his to change.
- **PROPOSED**: Claude's call. He has not ruled. Improve it freely, and say that you did.
- **BUILT**: in the app on `main`. **OPEN PR**: built, not merged. **PREVIEW**: only in a preview file. **NOWHERE**: not drawn anywhere.

A later ruling beats an earlier one. Where he changed his mind, the older ruling is named so you do not bring it back.

## 0. Where it stands in one look

| Screen | Design | In the app |
|---|---|---|
| Sor (Ask) | RULED, approved 3 Dec | BUILT (PRs 113 to 118) |
| Harita (the Map) | RULED, approved 4 Dec 11:42 AM | BUILT (PR 123) |
| The Brain's frame (Brain bar, groups panel, company window, Sor bar) | Approved 4 Dec 12:02 PM, **then changed** by his 3:06 PM words | BUILT in the round-3 shape (PR 124); needs the two-level change |
| Two levels (house and Brain), Bugün, Beyinler, Yeni Beyin, Ekipler, team page, chat window, thin strip, Geçmiş and Kurallar per Brain | PREVIEW 2, **waits for his review** | Beyinler and Geçmiş in the old round-3 shape are OPEN PR 125; the rest NOWHERE |
| A thing, a fact, a source, Ekle, Kaynaklar | PROPOSED ideas only (set A) | NOWHERE |
| Rapor, Paylaş, Görüşmeler | PROPOSED ideas only (set B) | NOWHERE |
| Kontrol, Para, Kurallar content, Brain settings | PROPOSED ideas only (set C) | NOWHERE |
| The customer's own HQ | PROPOSED ideas only (set D) | NOWHERE |

## 1. Rules for every screen (all RULED unless marked)

1. The look is `design/README.md`. Night ground, Archivo, the `--nw-*` tokens, no radius, shadow or gradient. Yellow only for "alive now" or "needs you".
2. All text plain Turkish. Fixed words: Beyin, Ajan, Ekip, HQ, **bilgi** (never "şey"). No invented labels: he removed "Açık sorular", "Canlı", "Bizim Beyin / Müşteri Beyni" as kind labels, and the Karne view.
3. No generic dashboard: no number tiles, no filler blocks, no rows like a spreadsheet. "We need to reorganize ... with more practicality and actual use cases, not just filler tabs."
4. Hover opens, click pins, Esc lets go. A block grows on hover; neighbours dim and do not move.
5. Nothing loops to catch the eye. He removed the blinking squares under team cards and on the strip.
6. No key hints printed on screen. The key map is behind `?`.
7. The logo is never a loading sign. The working sign of Ask is seven small points.
8. No "Durdur" (stop) button anywhere on the screens. PROPOSED: a "Duraklat" switch inside a team's settings.
9. Three kinds of Brain are three different screens: ours, public, customer's. "Be careful on what we are building."
10. The real app shows nothing "Örnek". It starts with one real Brain: newworker. Sample data is for previews only.
11. Any text and number can be edited by hand; the edit wins and carries a mark.
12. A design is shown as a finished-looking, clickable preview. He approves, then it is built once in the app.

## 2. The two levels (PREVIEW 2, waits for his review)

His words, 4 Dec 3:06 PM: "ekipler, geçmiş, kurallar should be specific to brains, not shown everything on one tab" and "im thinking we should group the hq under brain selection but not sure how to handle the ui and ux". This changed the approved frame, whose top bar was Bugün, Beyinler, Ekipler, Geçmiş, Kurallar.

PROPOSED answer, drawn in preview 2:
- **House level** (top bar): Bugün and Beyinler only. Search and the account mark on the right. No ask field on top (RULED, 1 Dec).
- **Inside a Brain** (the Brain's own bar): Harita, Ekipler, Kaynaklar, Geçmiş, Kurallar, plus Rapor, Paylaş, Sözleşmeler by kind of Brain.
- He was "not sure how to handle the ui and ux" of this himself. It is the first place where a better idea is welcome.

## 3. The Brain's frame

| Part | Ruling | Mark |
|---|---|---|
| Brain bar | The company name opens a menu to switch Brains. Phase shown with a colour per phase ("phases needs color codes"). | RULED |
| Company card | A small clickable drawing on the bar, no text beside it. Click opens a popup window with the company's tags and its important data, with fields taken from the research standard (Kim, Biçim, Ne yapar, Nasıl çalışır, own words, Bizim için), each marked Bulundu, Bizden or Onaylı. | RULED (the field list is SHOWN) |
| Public Brain mark | Only "Dış Beyin", a copy icon and a short countdown such as "4g 12s". The link lives 5 days. No money counter. | RULED |
| Groups and subgroups | A standalone panel on the left, parents with dropdowns, not a section of another panel. Subgroups can be picked (a project inside Projeler). Shuts to one square. | RULED (shut state SHOWN) |
| Sor inside a Brain | One bar at the bottom right that can be typed into at once. Expanding opens it as a column on the right, then full screen. It must never cover or disturb another screen. | RULED |
| Our view and their view | One switch on a customer's Brain. | RULED 28 Nov. Check whether preview 2 still carries it, and say so. |
| Health line | A health line at the top of every Brain. | SHOWN 28 Nov; not in preview 2. Decide and say so. |

## 4. Harita, the Map (RULED, BUILT)

- A dense 3D dot cloud like muse.newworker.site: dense groups, visible ties. **3D only.** He dropped the 2D view (4 Dec 11:26 AM) and the density switch.
- Every dot is placed by a rule (`previews/map-approved-notes.md`): a thing is a hub with its bilgi packed around it at one spacing, so the ball's size is the count; distance from the centre is how tied a thing is; each area owns a slice with a gap; tied things pull together; a missing place is an empty outline (boşluk).
- Rich colours that are easy to tell apart, one per area. **No brightness for sureness, no depth for time** (RULED 3 Dec 9:54 PM). Thin tie lines may carry the colour of what they tie.
- Slow turn, never fast, stops on touch. New bilgi pops into place.
- Names: areas always, the biggest things as you come closer.
- It must not drift far from the Muse design: "it should be the improved one".
- PROPOSED inside it: the tie weight per area, hub size by count, far dots a little quieter.

## 5. Sor, Ask (RULED, BUILT)

- The look of preview `ask-approved.html`: one centred column, the person's question on the right, a one-row field with the Brain picker inside, a plus button for a new question, history on the left only on the Ask page.
- Sources are dots after a claim in the document's colour; a dot opens its paper beside the answer. Three actions under an answer: Kopyala, Düzelt, Daha derin.
- Not built: the depth picker, Düzelt, dropping a file, tap answers.

## 6. Bugün (PREVIEW 2, waits for his review)

- RULED 4 Dec 3:06 PM: no Brain pictures on Bugün ("we already have them under brains tab"); rebuilt around practical, real use, not filler.
- This replaces the decided page of 26 Nov (Brains on a ladder in the centre), which he himself had defended on 3 Dec. Do not bring the ladder back.
- Still RULED from before: one screen without scroll; one question first, "does anything need me"; at most four waiting cards and three suggested moves with their price; he can talk to the Brain about a waiting card.
- PROPOSED in preview 2: an inbox across all Brains. Sizi bekleyen (approve in place), Önerilen, Yaklaşan, Siz yokken, and one money line on top.

## 7. Beyinler (PREVIEW 2, waits for his review)

- RULED 4 Dec 3:06 PM: columns for the phases, Brains grouped by phase. Our own Brain apart on top (RULED 26 Nov).
- RULED: a button for a new Brain "like we planned before", with a depth selection, the company card filled under advanced settings, and a box for "create presentation doc".
- Earlier RULED for opening a Brain: nothing starts on paste; a "Bu mu?" step to pick the right company; a draft until started; a draft is not counted as a Brain.
- PROPOSED in preview 2: six phase columns, drafts as dashed cards, the Yeni Beyin window with Hafif, Standart, Derin (each with price and time) and a total.
- OPEN PR 125 holds Beyinler in the older shape (our Brain wide, the rest in groups with a phase filter) and a shared small cloud (`MiniCloud`). The new session decides: rework it into columns, or close it and keep only `MiniCloud`.

## 8. Ekipler, the agent teams (PREVIEW 2, waits for his review)

RULED, his words of 4 Dec 12:15, 12:34 PM and 3:06 PM:
- The page shows the teams with some information on each. A click on a team opens the agents inside and its flow. **Users deal with teams, not single agents.**
- He wants to see: teams, agents, flows, cards and details, connected areas, history, performance, a chat with the team, and the team's own settings such as scheduled work.
- Team cards do not show "görev kabul" or a task count. No blinking squares.
- The analysis of each agent sits under the team's tab, not on its own page.
- The message button opens the chat as a **popup window**, not a side tab.
- Ekipler is per Brain.
- "No need brain areas" on this page.
- Keep it clean and effective. He doubts letting users create agents and flows ("we could become a n8n").

PROPOSED, drawn in preview 2 (see `sources/agents-page-proposal.md` for the reasoning):
- No builder for customers; they ask for a team ("Yeni ekip iste") and tune it inside limits.
- No coordinator agent. Code runs the flow; Sor with the team's tag is the team's voice. He asked "should we have a team coordinator?" and has not answered this.
- The team page: the flow drawn as a line of stations on top; tabs Görevler, Masa, Sonuç, Ayarlar; the per-agent table inside Sonuç.
- The chat window has a pin that moves it to the side, and a pinned chat stays when you move between Brains. His earlier wish: several agent windows pinned and resized with the page still visible behind.
- On a public Brain, Ekipler shows our teams working there.
- Four teams of ours: Araştırma, Sunum, Toplantı özeti, Beyin ekibi.

## 9. The strip at the bottom

- RULED 3 Dec 11:51 PM: only team names, organised, because there will be many teams. Our strip only on our own pages, never on a customer's Brain. "Son iş" with the time; hover shows the last 13 jobs; click opens the full log.
- RULED 4 Dec 3:06 PM: no squares, and thinner, "like vs code bottom strip".
- Older rulings he has replaced: squares as working signs, the blinking yellow square, spend and Stop on the strip.
- PROPOSED in preview 2: 26 px high, names only, a yellow number when a task waits. A P4 or P5 customer's Brain shows that customer's own teams; P2, P3 and public Brains show none.

## 10. Geçmiş and Kurallar

- RULED: both per Brain (4 Dec 3:06 PM). Geçmiş shows "dates, hours and performers" (28 Nov).
- Kurallar: only the two founders change them; four locked rules (SHOWN 28 Nov). Content not designed.
- PREVIEW 2 draws both per Brain. PR 125 holds a global Geçmiş, which no longer fits.

## 11. Pages never designed (ideas only, `sources/next-pages-ideas.md`)

One PROPOSED rule for all of them: nothing leaves the Map without a reason. A thing, a fact, a source and an upload open as sheets over the Map. Full pages only for places.

- **Set A, inside a Brain:** a thing, a fact, a source, Ekle (upload with a process bar, what it found and how it maps into the Brain: RULED 28 Nov), Kaynaklar.
- **Set B, winning a company:** Görüşmeler, Rapor ("this is what we found without your help, imagine what we can do with you": RULED), Paylaş.
- **Set C, running the house:** Kontrol with our read (tiers A, B, C), Para, Brain settings with Stop, Copy out, Destroy.
- **Set D, the customer's side:** their own HQ, guest account first, places that appear with the phase, the path from day 0 to day 10 to week 12.

Order he agreed in words: "we'll start by designing the agent page and go through the other pages one by one."

## 12. What is open with him right now

1. His review of preview 2 as a whole.
2. The two-level structure: is it the right answer to "group the hq under brain selection".
3. Coordinator agent or not; three teams or four.
4. Whether a pinned chat stays across Brains.
5. The tabs still marked "sonraki sette" in preview 2: Kaynaklar, Rapor, Paylaş, Sözleşmeler.
6. Pull request 125: rework or close.
7. A written yes for the new read calls the strip and Bugün need (`sources/s5b-contract-reads.md`: teams, queue, brief, next, and today's spend). No yes exists.

## 13. What the build needs that does not exist yet

- Team data: teams, their agents, their state. Today only the engine's agents exist as cards in `workers/*.yaml`.
- A source for "Önerilen" (suggested moves) and for the waiting queue across Brains.
- An exam score per Brain. Teams of a P4 or P5 customer.
- The depth of a question in the API.
Never draw a control that does nothing. Either the data exists, or the block says in one line that it is empty.
