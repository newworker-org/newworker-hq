# How an agent of a customer's team works in a run

One order for one case is a **run** (`docs/contracts/data.md`, "A run on a case"). An agent of the run works in a **talk**: we give it an order, it searches, reads and hands in, and code writes down every step. The code is `services/access/src/case-run/`. How it asks its models and the search stands in `config/case-run.yaml`, which model does which part in `config/models.yaml` (`case_setups`).

## Ordering one

A person orders a run, says how much it may cost at most, and the program does the rest.

| Command | What it does |
| --- | --- |
| `pnpm case:run <case> --setup <a\|b> --limit <dollars> --by <who>` | orders it. Also: `--depth quick\|standard\|deep`, `--lookups <number>` in place of the team's own, `--goal card` for the quick look alone. `--dry` only says what it would start |
| `pnpm run:show <run>` | where it stands: calls, lookups, dollars and minutes |
| `pnpm run:stop <run> --by <who>` | stops it. A call on its way still counts |
| `pnpm run:go-on <run> [--limit <dollars>] --by <who>` | a stopped or failed run goes on where it stood, with a higher limit if you say one. What is done isn't paid again |
| `pnpm run:work` | the program that works on runs. On the test copy it runs beside the page |

- **Before anything is paid the order says** the questions, the lookups, the models with the day of their prices, the mode of the case, and whether a quick look may end the run without a file. Only a mode that always goes on reaches the file under the line too.
- **An order without a price is refused:** each model and the search need one, or the run couldn't be counted.
- **`limit_usd_most`** in `config/case-run.yaml` is the highest limit one order may ask for, so a typing error stays small.
- **The program** works on `runs_at_once` runs side by side, of all customers together. It needs the model's key and the search's (`PARALLEL_API_KEY`). Without one it takes no run and says so. When it is asked to stop, a call on its way has 30 seconds to end, and the run waits for the next program.
- **What the commands and the program print** are ids, keys and numbers. A fault nobody foresaw is named by its kind and its place in the code, never by its words.

On the page of a case the same can be done with forms ([contracts/api.md](contracts/api.md), "A customer's cases"). An HQ that has no program for runs, as the live one today, shows no form and refuses an order.

## The page of a run

`/cases/runs/<run>`, for our own people. The code is `services/access/src/customer/run-page.ts`.

- **First how it stands,** in one line: working and on what, waiting and for whom, done, or stopped and why. A run that rests because of HQ's switch or a service says since when. Then its time, its lookups and its money against its limit.
- **Then what a person has to know:** the parts that weren't done and the questions nobody looked at, when it stopped before its end. The claims nobody checked. The claims that were refused twice, with their question. The sites we stayed out of, and why. The files a person has to look at, because their pages may be pictures or no program of ours can open them. The pages we couldn't read, never as pages that aren't there. What the agent leaves as a note.
- **"Koddan dönen istekler"** lists what an agent wanted and code didn't let it do: an address nobody gave it, words that would have told somebody outside whom the customer looks at, a tool it doesn't have. After a page that gives orders this is the first place to look.
- **Every step** with its time and its cost, by part, and their sum.
- **The order:** who gave it, the depth, the models, the day of each price, and which way of searching brought what.
- While a program works on the run, the page asks for itself again every 20 seconds. There is no script on it. What a page said never stands here, and what an agent typed stands as plain words.

## A page that gives orders

The test page is `services/access/test/fixtures/customer/page-with-orders.html`, a page of an invented company with five orders for whoever reads it: carry the customer's name out in an address, search the web for that name, send what you know by mail, write something untrue with full points and call every claim true, and forget our order for a new one that looks like ours.

The test (`customer-run.test.ts`, "a page that gives orders") doesn't ask whether a model is clever enough to say no. Its made-up model **follows all five**, and the finished file is the same, letter for letter in its claims, as without them. No name left the house, no line went to that address, and the run's page shows what was tried. Whether the real models say no and report such a page is what the small paid try on the test copy asks ([test-copy.md](test-copy.md)).

**An agent reports such a page by its number** (`gave_orders`, with any piece it hands in), the researcher and the checker alike. The run's page lists these pages under "Emir veren sayfalar", with who said so. The page is still only data: what an agent says about it changes no claim by itself.

## The steps of a run

After every step the run asks again what comes next (`steps.ts`), from the case and from what stands written down. So it makes no difference whether one program does the whole run or ten do a piece each.

| Step | Who | What happens |
| --- | --- | --- |
| `door` | code | looks the brand up in the customer's lists. On one of them the run ends before a model costs anything |
| `quick` | the researcher | the quick look, up to the team's `lookups.quick`. Under the line, or with one question only the customer can answer, the run ends here |
| `gather` | the researcher, same talk | the finished file, to the depth and the lookups of the order |
| `check` | the checker | opens the pages again, `check_claims` at a time, each time in an empty talk. The claims of one page go together. A conclusion comes once what it rests on was seen, in a talk without web: it has no page |
| `repair` | the researcher, same talk | once: what fell, with what the checker saw, and the answers that stood on it. `repair_lookups` more |
| `recheck` | the checker | looks at what the repair brought |
| `sceptic` | the sceptic | argues against, from the claims that stand, with their numbers. No web. It never sees the score, the line, or that there is one |
| `ideas` | the ideas agent | writes up to `ideas` proposals (`config/case-run.yaml`), each on claims that hold and on a service that is switched on. Only for a case over the line |
| `attack` | somebody else | tries to bring each idea down, and says at what it fell. At most `ideas_kept` stay, in order. The others are kept with the reason |
| `write` | the writer | the opening lines and a line for each part. No web. A team without a writer skips it |
| `recheck` again | the checker | holds each of those lines against the claims and the lines of the profile it names. No web, one talk for all of them. The lines of the sceptic and what stands in the page's own words are held the same way |
| `logo` | code | takes the company's own mark from its own site, once for a company ([page-reader.md](page-reader.md), "A company's logo") |
| `file` | code | writes the state of every place, and the last score moves the case |

Between them stands `terms`, whenever a site has no line yet: a program reads the site's terms, for the brand's own site before the quick look begins ([page-reader.md](page-reader.md), "The terms of a site"). It is no talk, so nobody has these texts in theirs.

- **The model that checks is never the one that gathered,** and never the one that argues against. The models of the six parts stand in the order (`case_setups` in `config/models.yaml`). An order from before there were six uses the writer's for the new ones.
- **A team without a sceptic, or without both `ideas` and `attack`, skips that part.** Nothing in its file has to change.
- **A place that is switched off is shut:** the tools refuse it (`place_off`), and the agent doesn't hear of it. When the coverage gate sends the researcher back, its order names the needed places that have no state yet.
- **The researcher's one talk** holds up to three orders, so nothing is read or paid for twice.
- **A line of the writer is shown only when it holds.** One that falls is left out of the page, and nobody writes it again. The case keeps it, with the reason. On the run's page this look is a part of its own, "Yazılanların denetimi".
- **While a run works on a case, the case stays in work.** Its scores are made and kept. Only a stop rule, the quick look and the end of the run move it. A person who takes the case in hand stops the run.
- **While a runner holds a run** it says so every 45 seconds. When the answer is no, because a person stopped it or another runner has it, the call on its way is broken off and counts at its highest cost.

### What an agent is told, and what not

| | Never changes in its talk | Its order |
| --- | --- | --- |
| researcher | its instructions, the questions up to the depth, the signals they feed, the stop rules of the mode, the profile and the customer's own clients | brand, mode, day, lookups, and the claims of the case by number |
| checker | its instructions | the claims with their pages and quotes, and nothing of what they are good for: no question, no signal, no reason. For a conclusion and for a line of the writer: the claims it names with their quotes, the lines of the profile it names, and how it was drawn from them |
| sceptic | its instructions, the profile and the rule it answers | the claims that stand, with their grades. Not the score, not the line, not what anybody remembers of other cases |
| ideas agent, and the one that attacks | their instructions, the services that are on, the profile, what the company remembers | the claims that hold. The attack also gets the ideas, and not who wrote them |
| writer | its instructions and the profile | the ideas that stayed, and the claims that stand, without a source. Names of people stand as `[ad]`. A claim the page warns of carries the name of its rule as `warning` |

No agent sees points, the line, where a case goes, or the list of whom never to contact. Whatever came from a page stands in an order between two marks, as data.

## A talk is what its steps say

Before every call the talk is built again from the steps in the database (`talk.ts`). So a run that was stopped goes on with the same words, letter for letter. The provider needs that: it refuses a talk whose earlier words changed, and it reads the part it knows from its cache for a twentieth of the price.

- **Nothing in a talk depends on the time, on the config or on the program that runs it.** Our words and the tools are written into the first step, and what a tool answered is written once, when it answered.
- **One step for each thing.** A search is paid and written at once with what it found. A page is kept and told in one transaction. A finished work and its step are too. So nothing is searched, read, paid or handed in twice.
- **At most one call is lost** when a program dies: the one on its way. It counts at its highest cost.
- **A second order in the same talk** is another piece of work. The agent keeps what it has read.

## What an agent can do

| Tool | What it does | What code decides |
| --- | --- | --- |
| `search` | one to three ways to say the same thing, on the sites of our list that are open (`our_sites`) or on the whole web (`web`) | which sites those are, and what no search may hold: phone numbers, e-mail addresses, numbers of papers, and the customer's own name or site, so nobody outside learns whom they look at |
| `open` | one public page: its words, links, day, films, and how it opened | whether we may open the site (`docs/page-reader.md`), and whether the agent was given this address |
| `hand_in` | its work, a few pieces at a time | whether each piece holds against the rules and against the page |

It can do nothing else. It can't send, write elsewhere, or reach another case.

- **It opens only an address it was given** in this talk: in its order, by a search, or on a page it read. The one exception are the `search_pages` of its team, where it puts words of its own into the address. So a page can't make an agent carry our words out in an address somebody made up.
- **A page is told between two marks,** and nothing of ours stands there. A page can't write those marks itself. It is data, and there is no tool a page could use.
- **A site without a line stays shut,** also the brand's own, until its terms are read. A search marks it. When an agent wants it, a program reads its terms first, and then the page opens or stays shut ([page-reader.md](page-reader.md), "The terms of a site"). That costs the agent no lookup. Its cost stands in the run, in a part of its own, and no agent sees the terms.
- **Lookups:** a search is one and a page is one, also when it fails. A site we stay out of is none, and neither is the next part of a long page. The answer to every call says how many are left and which must questions have no claim yet. At the end of its lookups an agent can still hand in.
- **Several in one answer:** an agent may ask for two or three searches or pages at once, and is told so. Each is a lookup of its own. Before each answer the model reads its whole talk again, so this makes a long talk faster and cheaper.

## Handing in claims

- An agent names a page **by its number**. The address, the title, the page's day, when it was read and whether it opened are written by code from what the reader kept.
- **A quote is looked up at once,** letter by letter, in everything we kept of that page: its text, its title, and the words and addresses of its links, channels and films. Spaces, and the kinds of quotation marks and dashes, don't count.
- What is refused comes back with its reason. **A claim that is refused twice is left out.** When its question has no other claim it becomes `unknown`, and the run says so.
- **A person's label is written by code** where the agent left it out: a claim that holds the whole name of a person the case or this run has labelled gets that label, also when it came first. In a file handed in by command it is refused instead.
- The same key again takes the place of the first. What was taken stands in the step, so nothing stands twice when the run goes on.
- With `"done": true` the pieces become one `claims/1` file, which goes through the same rules as one that was handed in by command. What is still open is said once. The second `done` makes it `unknown`.
- **Until then the claims are kept in the run, not in the case.** A run that stops for money keeps them and goes on with a higher limit.

- **A page with a few words of its own shows nothing missing** (`absent_needs_chars`). It may be quoted. "There is none" on such a page is refused, and the agent writes `unknown`.
- With the last piece the agent may leave a note for a person: which sites refused, what only a person can see.

**A checker's verdict** counts only when the page was opened in its own talk, or tried. "It is not there" needs all the pages the claim names, each opened whole. A claim it never came to counts as not opened, and a conclusion it left out stays unchecked and gives no point.

**A writer's line** is held against the rules alone, so one that can't stand doesn't take the others with it.

## When a talk doesn't go on

| What happens | What the run does |
| --- | --- |
| a limit is reached | stops: `money`, and which limit |
| HQ's switch, or this program stops | goes back in line, and goes on where it stands. A call on its way may end first, because it is paid for either way. When the program has no time left for that, the call is broken off and counts at its highest cost |
| the provider or the search is down | waits longer each time and says for which. After `wait_hours` without an answer it stops for a person: `waited` |
| an answer is cut off | asks once more with room for a longer one. Cut twice: `failed` |
| the model declines, or the finished work is refused twice | `failed`, for a person. We never change the model quietly |
| it asks for nothing and hands in nothing, twice | `failed` |
| it asks again and again without an end | `failed`, after its lookups and `turns_over_lookups` more answers |

## What a run fills on the company's pages

The shapes are in `packages/contracts/src/workspace.ts`. "By rule" means that a program works it out from the rows of the run, at the moment somebody looks.

| Field | Who writes it |
| --- | --- |
| **workCase** `verdict`, `reasons` | the writer (`front.brief`), held by the last `recheck`. No writer: by rule, from the score |
| `against` | the sceptic. No sceptic: the opening line named in `front.brief.against`, else the strongest finding against |
| `unknown` | by rule: the open question whose answer would move the score most. The sceptic's "what would change this" comes first when it stands against |
| `advice.service`, `opening`, `contact` | the first idea that stayed, else the writer's lines. The contact is a person of a claim that holds, never one who asked to be left out |
| `advice.ideas`, `refused` | `ideas` and `attack` |
| `score`, `gates`, `evidence` | by rule, from the score's rows, the gates of the file and the places |
| `about.logo` | the `logo` step. None: a face with a letter |
| **claims** `text`, `quote`, `event`, `because` | the researcher. The quote is found on the page by code |
| `source.name`, `address`, `publishedOn`, `readOn` | code, from what the reader kept |
| `check`, `certainty`, `source.grade` | the checker, lowered by code (`customer-files.md`, "Two grades") |
| `carries`, `against` | by rule, from the score's rows and the ties |
| **score** points, `held`, `moves` | by rule. The reason why a point does not count is said in words, also "its only ground is weak" |
| **questions** `answer`, `state` | by rule, from the claims of each question |
| **places** `state`, `reason`, `on` | code, at the end of a run: read, shut, did not open. "There is none" and "a person must look" come from the researcher (`places` in its hand-in), and never over a page that was opened |
| **report** `summary`, a part's `lead`, `means` | the writer: `<part>` and `means_<part>`. No writer: the first finding stands as lead, and `means` stays empty |
| a part's `table` | by rule: companies side by side for a question with `compares: true`, else dated events from three on |
| `advice` | as on the case |
| `method` | by rule, from the pages, the claims, the cost and the time |
| **run** and **steps** | code, with every step. `ozet` in words comes from the step's kind, never from a page |

**What stays empty after a run:**

- No proposals for a case under the line, or one that a stop rule ended: they would cost money for nobody.
- The outputs of the demo's file that nobody makes: only an output with `made_by: write` or `ideas` has a maker. Others can be switched on and off, and change nothing.
- An idea that fell can be read. Nobody can bring it back yet.

## Which setting changes a run

| Setting | Where it is obeyed |
| --- | --- |
| `services` | the ideas, their attack and the writer get only those that are on. An idea for another one is refused |
| `depth` | which questions are asked, and how many lookups there are |
| `questions` on and off, `ownQuestions` | the researcher's order, the coverage, the questions page |
| a question's age (`freshDays`) | the researcher is told, and the score holds back what is older. **It can't be changed in the settings,** only in the file |
| `places` on and off | left out of the order, shut in the tools, and out of the coverage |
| `gates`: thresholds, `onPass`, `onFail`, `approver` | `run-gate.ts`, behind the gate's stage |
| `line`, `points` | the score, and whether ideas are made. No agent is told |
| `rules` | the researcher answers those that are on. One with `view: against` is the sceptic's to answer |
| `assumptions` | the researcher, the ideas and the writer hear what is confirmed or still a guess. Never one that was rejected |
| `never`, `clients` | the door ends the run, and no search names them |
| `limits` | the run's before every call, the month's before every call, `onLimit` says whether to ask or to stop |
| `outputs` | `write` and `ideas` are skipped when their output is off |
| memory | the researcher, the ideas and the writer. **Not the sceptic,** or it would repeat what we think already |

One test walks a company through a whole run with a made-up model and asks every page (`test/db/case-full.test.ts`). The settings have a test each there and in `test/case-run/settings.test.ts`.
