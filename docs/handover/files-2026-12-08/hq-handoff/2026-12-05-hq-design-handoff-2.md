# HQ design: hand-over 2 (5 Dec 2026, 3:15 PM Istanbul)

For the fresh agent who continues the HQ planning and design with esad. The thread before you ("Plan the remaining HQ screens") answered three rounds of his points in text and then made preview 4. He retired it as too long. The hand-over before this one is `2026-12-05-hq-design-handoff.md` in this folder; it still holds his seven points on preview 3 word for word and the rules of the work. Read it after this one.

## 1. Your first reply

His words, 5 Dec 2026, 3:12 PM Istanbul:

> "ok create a handoff brief for the fresh agent to continue the work. it'll start by telling me what should we tackle next and what is left? Also why did this whole build took 3 hours just to preview and are we building everything twice again? next agent should give me the best suggestions ideas"

So your first reply is text only, short, and answers four things in this order:

1. **What we should tackle next** (one recommendation, with the reason).
2. **What is left** (the list in section 5, sharpened by you).
3. **Why preview 4 took three hours and whether we are building everything twice** (the facts are in section 4; give him your own honest reading and a better way).
4. **Your best suggestions and ideas.** He wants to be impressed and wants his own thinking improved, not agreed with. Be concise.

Build nothing before he says go. He has not reviewed preview 4 yet: when his review comes, his words on it beat everything in this brief.

## 2. How he works (binding)

- Talk to him in plain, short English. Screen text is plain Turkish. Fixed words: Beyin, Ajan, Ekip, HQ, bilgi.
- A proposal first, an explicit go before any build. Never read his yes wider than what he said. A later word of his beats an earlier one. His words beat any summary, this one included.
- The lead plans, briefs and reviews. Smaller agents (Sonnet) build. His words: "dont build anything yourslef", "use small agents".
- No real people or companies in samples. Names start with "Örnek"; the only real name is newworker; the sample person is "Örnek Kullanıcı" (ÖK).
- No invented facts, labels or numbers presented as decided. Mark your proposals as proposals.
- He judges with his eyes on a laptop, on a moving screen. He dislikes pages that drown in text, snapping motion, and anything that looks like a generic software dashboard. He asked for "bloomberg terminal vibes" without overwhelming the user.
- In the repo `newworker-org/newworker-hq`: nothing is built before he approves the design; nothing merges without his tap; `db/migrations`, `docs/contracts`, `packages/contracts` change only with his written yes for that exact change; the engine (search, answers, exams) is on hold by his word of 4 Dec. Read that repo's `CLAUDE.md` and `design/README.md` before proposing anything that touches it. The project's default repo `sousheyyy/newworker` is only the public website.

## 3. Where things stand

**Preview 4** (sent to him 5 Dec, about 3:00 PM; not reviewed): https://claude.ai/artifact/P6TWJ1x2RKaTAJoxEa4ntX
Preview 3 is still at https://claude.ai/artifact/WgtGc9NUNM8Hwu9k2s34nd.

Source and everything needed to rebuild it: `/mnt/project-files/hq-preview-4/`
- `brief-4.md`: the build brief (the frame, zone sizes, the motion table, the data, one section per builder, the gold English instruction for the Planlayıcı agent). The best single file to understand the design.
- `STAGE1.md`: the shell's functions and the data shapes. `NOTES.md`: which file owns what. `fixes-1.md`: the lead's 15 review fixes.
- `src/` (23 JS files, 18 CSS files), `build.js`, `check-frame.js`, `checks/` (each builder's check and screenshot script, plus `check-fix-*.js`), `hq-preview-4.html` (the published page).
- To publish again: `node build.js out.html`, wrap it as `<!DOCTYPE html><html lang="tr"><meta charset="utf-8">` + file + `</html>`, and republish to the same artifact (slug `b2ec1a8b-94fb-4cb9-80c6-09e68677d768`).

**What preview 4 shows**
- The frame in five zones: top bar "where am I" (the mark opens Bugün; the name beside the mark is the Brain picker; tabs follow the scope; counts of bilgi, bağ, boşluk, bekliyor in Biz and Onlar), left rail "mine" (pinned teams as two-letter marks, other pins with one mark shape per kind, verb "Sabitle"), middle "the work", right side "ask and detail", bottom strip with one live line that opens into a deck with Şimdi, Sırada, Sorunlar. Side zones are pinned or tucked and open when the pointer rests on the edge.
- Floating team windows: up to three, snap, dock to the side, minimise to the rail, no dark scrim, the page behind stays usable.
- Phases: the checklist per phase, ticked by the system or by hand ("elle"), "ready" raised when full, manual "Eksikle geç" that lists what is missing, "Faz seç".
- Share link on a Dış Beyin: a chip with five day squares and time left; a window with the link, a six-digit code, "5 gün uzat", who opened it, "Bağlantıyı kapat", "Daveti kopyala".
- The team page: the flow as a read-only circuit (agents side by side, a loop with its limit, a person's gate, an optional branch, inputs from the left), the task view with each station's trace and two stopped tasks, the agent sheet in seven parts (Görev, Okur ve yazar, Araçlar, Talimat in English, Yöntemler, Sınırlar, Sınav), the research plan window (Hafif, Standart, Derin = 6, 14, 24 questions), Analiz with three charts (quality per week, where it goes wrong, money).
- A motion kit of five moves (travel, grow, count, arrive, answer with "Geri al").

**Known faults in preview 4**
- On a phone the top bar is three rows (125 px, 153 px on a public Brain); the frame check wants 89. Nine of 110 frame checks fail for this and one drag check is off by 1 px. Every other check passes.
- No rail on a phone. The strip and deck show nothing on public, P2 and P3 Brains. The counts are not shown on Bugün and Beyinler of newworker.

**The repo, checked 5 Dec 3:13 PM:** PR 125 (Beyinler in the old shape, global Geçmiş, MiniCloud) and PR 126 (the 4 Dec hand-over pack) are both still open. On main: Ask, the Map, the Brain frame in the older shape. Nothing of previews 2, 3 or 4 is in the app. The app has no team data at all: no tables or API for teams, tasks, stations or results.

## 4. The facts on time and on building twice

**The clock on 5 Dec (Istanbul time).** 11:29 AM his seven points; three text rounds until his go at 12:42 PM; 12:44 PM start; 1:19 PM stage 1 done (the brief, then two builders: the shell and the data); 1:53 PM stage 2 done (six builders side by side); 2:12 PM the lead's review of about 60 screenshots and the fix list; 2:52 PM one fixer done; 2:56 PM published. So 2 hours 14 minutes from his go, about 3.5 hours from his first message. About 2.5 million subagent tokens over nine Sonnet agents.

**Where the time went**
- The preview is not a sketch. It is 636 KB of hand-written HTML, CSS and JavaScript (about 4,800 lines of JS in 23 files) with working windows, drag, live data, charts and motion, plus more than 400 written checks. It is a second small app.
- Scope: the whole frame, the team page, the agent sheet, the plan window, Analiz, phases and sharing went into one round. One round was one long wait with nothing to look at.
- The fix round alone was 40 minutes for 15 fixes, much of it screenshots: the Map runs on software graphics in the build machine, and one screenshot run takes over 10 minutes.
- Stage 1 had to rebuild preview 3's frame into the new zones before anyone else could start.

**Are we building twice? Yes.** Previews 2, 3 and 4 are throw-away HTML. None of their code can go into the app, which is React in `apps/hq`. What does carry over: the decisions, the Turkish words, the data shapes, the sample data, the agents' English instructions, the token use, and the promises the checks test. The frame alone has now been built four times (three previews and PR 124).

**What the last lead proposed on 4 Dec and he has not ruled on:** design in the app itself, on recordings, instead of throw-away HTML. The app already has a dev-only sample mode (`?ask=<name>` recordings, `map/sample.ts`, `frame/sampleCard.ts`). This is your strongest lever, so think it through before you answer him. Things to weigh, as the last lead sees them (proposals, not rulings):
- Screens whose shape he has approved could be built once, in the app, on sample data, and judged on a preview link of the app. The frame of preview 4 is the first candidate once he has reviewed it.
- Screens still undecided (danger zone, Para, the prospect's page) could stay as small single-screen sketches, one screen a round, 20 to 40 minutes, not a whole product.
- The repo's rule "nothing built before esad approves the design" stays: a sketch earns the approval, the app build follows it.
- The team screens have no data behind them in the app. Building them for real needs tables and an API, which are contract changes that need his written yes. Until then they can only run on sample data.
- Smaller rounds also fix the waiting: he sees something every half hour instead of once in three.

## 5. What is left

**Waiting on his word (the last lead's calls, none ruled)**
- Sunum as its own team (he said: "you give the best call").
- The exam gate (P4 to P5) cannot be passed by one person; it goes to a second founder.
- The names Şimdi, Sırada, Sorunlar, Sabitle, Daralt.
- In Biz, a customer's waiting count is grey and reads "onları bekliyor"; yellow only in Onlar.
- The rail is the person's own and stays the same inside a customer's Brain.
- Task codes (AR-0124 = team letters and a running number) shown small and grey after the name.
- Contract changes that need his written yes at build time: "Yöntemler" (method files) on the agent card, a code on share links, and every table and read for teams.
- From before: one bar with the Brain as scope, close PR 125 and keep only MiniCloud, the real customer name in `previews/ask-approved.html` of PR 126 to fix before merge.

**Screens not designed yet, by flow**
1. Running the house: the danger zone for a Brain (rules approved 26 Nov: Stop, Copy out, Destroy with safeguards, in `ui-2026-12-04/03-his-words.md`; never drawn; it is the only home of Pause since he removed "Durdur" from every screen; open: what "flush" meant, the lawyer's wording), Para, Kontrol, Brain settings, alerts.
2. Winning a company: Rapor, the page the prospect sees behind the share link and its code, Görüşmeler.
3. Inside a Brain: the sheet of a thing, of a bilgi and of a source, the hand fix, Ekle, Kaynaklar. A click on a Map dot still opens nothing in the app, and this is the one gap with data already there.
4. A new team: ask, set-up, exam, trial, live (the agent sheet shows the exam and a trial block only).
5. The customer's side: sign-in, and Bugün by seat role (his word: "when time comes not now").
6. The phone: the top bar, and whether the rail exists there.

**His standing wishes to keep in view:** agent instructions only in English and detailed; flows with loops and joined inputs; analysis in graphs, not text; a realistic research agent; windows like a terminal's; motion that feels alive and not snapping; five zones a person learns once.

## 6. Lessons from this round

- Give builders one brief, files of their own, and their own check and screenshot scripts. Eight builders did not collide because no two owned the same file.
- Frame containers need `overflow:clip`, or a `scrollIntoView` pushes the whole frame out of place.
- Every count on screen must come from one function, or the numbers disagree across the bar, the rail and the strip.
- A subagent's edit that loosens an existing check is refused by the permission system. Fix the product or report the red check; do not route around it.
- Look at every screenshot yourself before he sees anything. The review found 15 real faults in a build whose own checks all passed.
- Project memory: read `newworker-hq-product-repo-dec04`, `newworker-hq-preview-4-dec05`, `newworker-hq-phase-share-left-rail-dec05`, `newworker-hq-frame-round2-dec05`, `newworker-hq-seven-points-proposal-dec05`, `esad-working-preferences`.
