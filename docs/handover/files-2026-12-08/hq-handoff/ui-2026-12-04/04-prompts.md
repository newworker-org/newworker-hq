# Prompts for the screens session

Paste one prompt per message. Prompt 1 starts the first session. The others are for the jobs that follow. Each is written so the agent knows the goal, the reason and what to hand back.

---

## Prompt 1: start (paste this first)

```
You are taking over the design and build of the screens of newworker's HQ. I am Muhammed, one of the two engineers and the person who decides. The work so far was done on another Claude account that you cannot see. Everything you need was written for you in this repository under docs/handover/ui-2026-12-04/.

Why this matters: the HQ is how we present the product to customers, and how we run our own company on it. The engine works well enough for now. The screens are what I am not yet happy with, and an earlier design round failed because the agent built from part of the plan and invented the rest. Do not repeat that.

Step 1, read, in this order, completely:
- docs/handover/ui-2026-12-04/README.md, 01-project.md, 02-screen-decisions.md, 03-his-words.md
- CLAUDE.md and design/README.md (both binding)
- Open docs/handover/ui-2026-12-04/previews/hq-preview-2.html in a real browser and click through every screen and state (use Playwright and take screenshots at desk width 1440 and phone width 390). Do the same for map-approved.html and ask-approved.html so you know what I already approved.
- Skim apps/hq/src/ to see what is built, and docs/contracts/api.md to see what the screens can read today.

Step 2, answer me in one message, in plain short sentences, with three parts. Build nothing and change no file yet.

A. Where it stands. One short table: each screen, what I ruled, what is only proposed, what is built. Tell me anything in the hand-over that contradicts itself or that you could not verify in the code.

B. Your score of preview 2. Score each screen and the whole from 1 to 10 on: does it do a real job for a real user; is it clear at a glance; does it follow my rulings; does it follow the look in design/README.md; does it feel like a next-generation product and not a generic dashboard; can it be built on the data we have. For every score under 8, say exactly what is wrong and show the fix. Be strict. I do not want praise.

C. Your own better ideas for the whole set, and the path. Where would you design it differently and why, with the names of real products that solve the same problem well. I am especially unsure about how to group the HQ under the Brain selection, about the agent teams page, and about Bugün. Then the best path from here to the built HQ: which screens in which order, what is previewed first, what needs new data or a contract change, and what I must decide. Give one recommended path, not a menu.

How I want you to work:
- Do not be a yes-man. If one of my own ideas is weak, say so and say what is better.
- Do not invent labels, pages, numbers or areas. If the plan has no answer, say that and mark your idea as a proposal.
- A later ruling of mine beats an earlier one. My own words in 03-his-words.md beat any summary.
- Never read my yes wider than what I said.
- Text first when I ask for ideas. A finished-looking clickable preview when I ask to see it. Never a wireframe.
- Nothing is built in the app before I approve its design. Nothing is merged without my tap. Contracts (db/migrations, docs/contracts, packages/contracts) change only with my written yes for that exact change. The engine is on hold: do not touch search, answers or exams.
- All screen text is plain Turkish. Talk to me in plain English.

End your message with the one decision you need from me first.
```

---

## Prompt 2: ideas for one page, in text

Use when you want thinking before anything is drawn.

```
Give me your best design for <page> in text only. Do not build anything.

First list what I already ruled for it (from docs/handover/ui-2026-12-04/02-screen-decisions.md and 03-his-words.md) and what is only proposed. Then describe the page as a user meets it: what they see at rest, what they do first, what happens on hover and on click, every state (empty, loading, working, error, full with 100,000 items). Name which real data each part reads and say plainly where that data does not exist yet.

Then give me two things: what you would do differently from the current proposal and why, and the one or two real products that do this best with what you would take from each. Keep it under 400 words. End with the questions only I can answer.
```

---

## Prompt 3: a preview round

Use after you agreed the ideas in text.

```
Build a clickable preview of <screens> as one self-contained HTML file, on sample data, in docs/handover/ui-2026-12-04/previews/<name>.html. Nothing goes into apps/ or services/.

Start from previews/hq-preview-2.html so the frame, the Map and the tokens stay the same. It must look finished, not like a wireframe: the real fonts, the real tokens from design/README.md, real Turkish text, small icons with short labels, every hover and click working. Sample names start with "Örnek"; no real company or person.

Before you show me: open it with Playwright at 1440 and 390 wide, click every control, read the console, and look at your own screenshots with a critical eye. Fix what looks unfinished. Then check it against the ten yes-or-no questions at the end of design/README.md and against every ruling for these screens in 02-screen-decisions.md.

Hand back: the file, the screenshots, a list of what changed, and a list of every call you made that I have not ruled on. Publish it as an artifact too if you can, so I can click it on my phone.
```

---

## Prompt 4: a build page

Use only after I approved a preview.

```
I approved <preview file>. Plan its build in the app, then run it.

First write the build page as a file in docs/handover/ui-2026-12-04/build/<name>.md and show me a five-line summary before any code:
- At most three tasks. One task is one branch (t/<id>-<short-name>) and one pull request small enough to review in ten minutes.
- For each task: what it builds, which files, which calls of docs/contracts/api.md it reads, its tests, and what "done" means.
- Anything that needs a change in db/migrations, docs/contracts or packages/contracts goes on one list for my written yes. Do not start those tasks before I say yes. Never draw a control whose data does not exist.
- What happens to open pull request 125.

Then run it with separate workers, one per task, each from its own written brief (Sonnet for a task with a clear brief and tests, Opus where the look or a contract is the risk). One independent reviewer per pull request, one round of fixes. You hold the decisions and do not build in this session.

Rules that bind every worker: CLAUDE.md, design/README.md, tests with the code, `pnpm check` run and its output pasted in the pull request, the built screen compared by screenshot with the approved preview at 1440 and 390 wide. The real app shows no sample data.

Hand back: the pull requests with one sentence each, the screenshots beside the preview, what was not done, and one merge card. Nothing merges without my tap.
```

---

## Prompt 5: an independent review of a built screen

Use in a fresh session, so the reviewer did not build it.

```
Review pull request <number> as someone who did not build it. Read the approved preview (<file>), the rulings for this screen in docs/handover/ui-2026-12-04/02-screen-decisions.md, CLAUDE.md and design/README.md first.

Run the app, open the screen with Playwright at 1440 and 390 wide, and compare it with the preview side by side. Then read the diff.

Report, most serious first: where the built screen differs from the approved preview; any ruling of mine it breaks; any rule of CLAUDE.md or design/README.md it bends; a test that cannot fail; dead code; a control that does nothing; text that is not plain Turkish. For each: the file and line, what a user would see, and the fix. If it is good, say so in one line. Do not fix anything yourself.
```

---

## Prompt 6: hand over to a fresh session

Use when a session has grown long.

```
This session has grown long. Write a hand-over so a fresh session can continue without this chat.

Update docs/handover/ui-2026-12-04/02-screen-decisions.md in place: move what I ruled today under RULED with my exact words and the date, mark what is now built, and list what is open with me. Add my words of this session, unchanged, to the end of 03-his-words.md. Write docs/handover/ui-2026-12-04/NEXT.md: what is running, what waits on me, the next three steps in order, and any trap you met. Open one pull request with these three files.

Then give me the one prompt to paste into the fresh session.
```
