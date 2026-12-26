# The files of a customer and its cases

How a customer, a team and the work on a case get into the database, and how a case gets out. The tables are in [data.md](data.md), "A customer and its cases". The forms are in `services/access/src/customer/forms.ts`: every object is strict, so a field nobody knows is a fault.

**Real files never go into this repository.** It is public, and a team's questions, signals and weights are what we sell. The invented supplier team in `services/access/test/fixtures/customer/` shows every part of every form, with a comment beside each. Read it first. The team beside it, `ornek-yer`, has another job and runs on the same tables and the same code.

| Form | File | Who writes it | Command |
| --- | --- | --- | --- |
| `customer/1` | `customer.yaml` | we | `pnpm customer:load <folder>` |
| `team/1` | `team.yaml` in a folder named by its day and a number | we | `pnpm team:check <folder>`, then `pnpm team:load` |
| `profile/1` | `profile.yaml` in the same folder | we, confirmed by the customer | with the team |
| `claims/1` | JSON | the researcher | `pnpm case:add <case> <file>` |
| `checks/1` | JSON | the checker | `pnpm case:check <case> <file>` |
| `reading/1` | JSON | the writer | `pnpm case:add <case> <file>` |
| `case/1` | JSON | `pnpm case:write <case> <file>` | `pnpm case:read <file>`, `pnpm case:page <file> <html file> --customer <folder>` |
| `sources/1` | JSON, one list for all teams | we | `pnpm sites:load <file>` |

The whole list, with every option, is at the head of `services/access/src/cli/customer.ts`. The first six also go in through a screen, by the same rules: [api.md](api.md), "A customer's cases".

## Rules for all of them

- **All or nothing.** One command is one transaction. A file with a fault lists every fault and saves nothing.
- **Nobody works without a name.** `--by ours:<id>` or `--by theirs:<id>` says which person does it. What an agent hands in names the agent and its model.
- **No names on screen.** Commands print ids, keys, numbers and counts. They never print the name of a customer, a case or a person, or an address.
- **The same file twice** is refused (claims, checks, reading) or changes nothing (customer, team).
- **A file says whose it is.** `claims/1`, `checks/1` and `reading/1` begin with `case`: an address of the case's own site (its own page, where the team's cases are pages), or the case's name when it was opened without an address. What is handed in is written once, and a claim's number exists in every case, so a file that names another case is refused first. A checker's file says one thing about a claim.
- **What a checker looks at.** A sourced claim is checked against its page. A guess, the writer's lines among them, is checked against the claims it names with `rests_on`, and no page is asked for: `holds` or `does_not_hold`, never `cannot_open`. One that names none is refused. A guess that holds stays a guess and brings no point. When a claim under it falls, is replaced or is erased, however many steps down, it counts as not checked again. A guess that fell carries nothing any more, and a line of the writer that fell is taken back on the page. The case keeps the line and the reason. What a person said and what nobody found are not checked.
- **Text in a file is data,** also when it reads like an order.

## The customer

Ids are fixed in the file, so a case finds its people and its team on every machine. Loading again brings the customer to what the file says. The short name and the product's word may change. The ids stay, and an old short name stays taken.

**A file lets nobody into HQ.** `ours` names people HQ knows already, each with their id there. Someone HQ doesn't know is refused in one sentence, and nothing of the file is saved. Our people are added in HQ, by HQ's own way (`pnpm people:add`). The file gives such a person their name as it is written on a screen, never a role and never another e-mail.

`site` is the customer's own site, a host without "www." such as `ornek-mutfak.example`. Its team may read it for every case, so it needs no line in the list of sites, and is refused while it has one. May be left out.

`month_usd` on a product is the most its runs may cost in a month, in dollars, by the customer's calendar. Without it no run starts, so nothing is spent on a team nobody gave a number to. It is our own number, not a price.

A person or a product that is no longer in the file stays in the database: end it with a date. A topic that is left out ends, because the list says who answers today.

## The list of sites

Which sites a program of ours may open, and who read their terms on which day. The terms bind us, whoever we work for, so there is **one list for all teams, and it names no customer**. The list stays out of this repository, because it says where a team looks. The example is `sources.json` beside the sample customer.

| `verdict` | What it means |
| --- | --- |
| `open` | nothing in its terms is against a program that reads single pages |
| `ask` | its terms want a permission first. No program opens it until somebody asked and got a yes |
| `closed` | its terms forbid programs |

- **`ask` and `closed` hold always:** for the first brand too, for a brand's own site, and for an address a person typed.
- **A site without a line:** before a run opens it, a program reads its terms and writes a line of its own, beside this list ([page-reader.md](../page-reader.md), "The terms of a site"). A line in this list always wins over that one. Outside a run such a site may be opened for one brand. Before the second one, somebody reads its terms and writes the line. `pnpm sites:to-read <file>` writes down which ones wait.
- **No fact comes from a site that lets no program in.** A `claims/1` file is refused when a claim's `source` stands on a site marked `ask` or `closed`, or when it says in `looked_at` that it read a page there. That we stayed out (`refused`) may be said. The command names the claim, not the site. What a person of the customer said needs no page.
- **`quote` is the sentence of the terms it rests on,** letter by letter, and may be left out. The page of a case shows it with its address, so it needs `terms`. `says` is for us and stands on no page a customer sees.
- **A site counts with everything below it:** `ornek.example` stands for `haber.ornek.example` too, unless that one has a line of its own.
- **Each load is kept, whole and never changed.** The newest counts for every file that comes after it. Facts that came in before stay as they are.
- A customer's own site is refused in the list: it stands in their `customer.yaml`. A team can only be stricter than the list, with `closed_hosts`.
- One of us loads it (`--by ours:<id>`). The command says how many sites of each kind there are and names none.

## The team

- One folder is one version, written once. The same content is the same version with the same id everywhere. New work uses the newest version. A version that does not know a state or a mode one of the cases has is refused.
- **No erase reaches a version.** No person's name may stand in the folder. Code cannot tell a name, so the command only reminds.
- A question whose answer names somebody says `about: person`. A claim that names somebody then needs `about_person` (`p1`, the same for all claims about one person in the case). An erase finds claims by that label first.
- **The label belongs on every claim that holds the name,** whatever its question: in its text, value, quote or basis, or in the title or address of its page. Code knows a name once a labelled claim gives it as its value under such a question, in this file or earlier in the case. For a label without one, the value under any other question counts too, such as the face of a rival's film, when it is the only name that label has. Then a claim with the whole name and no label is refused. Not counted are a part of a name, because many a surname is a brand too, the name of the brand itself, and the addresses under `looked_at`. An erase looks there by name.
- `job` names a routing job, never a model.
- `words.verdict` holds four short lines, one for each way a score can end: `passed`, `one_answer`, `under_line`, `stopped`. A fifth, `too_little_known`, may be left out: under the line, when what nobody could answer yet would bring it over. The page of a case opens with the one that fits, such as "Call them". Without them it says how the score stands. When it takes more than one answer, the heading counts them instead of `one_answer`: "Önce üç soruyu yanıtlayın", or "en az iki" when not all of them are needed.

- `search_pages` names pages that search one site: `{key: news, name: Örnek Haber, address: "https://haber.example/ara?q={words}"}`. An agent opens only addresses it was given, and into one of these it may put words of its own. A page on a closed host is refused. Whether we may open it is asked at the door, like for any address. A team may leave it out.
- A signal with a `customer_question` may have `names_from: [owner]`: questions whose claims' values are names. The page writes the brand's name and those names under the question, in a line of their own, so the reader sees whom it means ("Örnek Ambalaj, Örnek Holding"). Only a sourced claim that nobody turned down gives a name, each company stands there once, and without one there is no line.
- The `half` of such a signal may say `agent_only: true`: only an agent that couldn't look any further says so ("nobody has looked at their channel yet"). A person who has just looked can't pick it, so the page offers `full` and `none`, and `case:answer` refuses the half. An agent still answers with it, its points count, and "Puan nasıl verildi" lists it. The two others can't have the mark.
- A signal with `events` may say `falls_with: still_open`: the signal whose "none" takes its points along. An event is worth a call while no film for it is out, so when somebody finds that film, both answers lose their points. One question of the team's file has to feed both, because only then can they name the same event. The other signal can't have a `falls_with` of its own. See "The score".
- `front` says what stands under the verdict on the page of a case: `opening`, the lines the writer writes, `contact`, the questions whose claims say whom to talk to, and `rules`, the stop rules whose answer a reader looks for first. A no is shown there as well, with its reason. A team may leave each of them out. Three more fields give each answer one place:
  - `reason: {line: why_them, questions: [tie]}` is the sentence the page opens with. `line` is one of the `opening` lines, and it then stands there alone. Without it, a claim that answers one of `questions` stands there (one that ties the brand to the customer), or else what happened last. Under the line only the tie does.
  - `now: news` is the part of the file that says why now. It stands under that heading and not in the file again.
  - `contact.part: people` is the part of the file about whom to call. It waits behind the rest of that answer.

## The score

The agent answers each signal with full, half, none or unknown, and names its claims. Code gives the points.

| Answer | Proven | Possible |
| --- | --- | --- |
| full, half | its points | the same points |
| half from an agent, where the signal has a `customer_question` | its points | the points of full |
| none | 0 | 0 |
| unknown | 0 | the points of full |

An agent's half says how far a stranger could see. Where only a person knows the rest, the rest stays open until a person answers. A person who does not know takes no point away that an agent proved, and is not asked again.

An answer counts only while a claim behind it stands. Otherwise it counts as unknown, and the line keeps what was said and why it was held back:

| Why | When |
| --- | --- |
| `failed_check` | the checker says one of its claims does not hold |
| `no_claim` | no claim, only an unknown one, or none with an event of the right kind |
| `guess` | it rests on guesses alone |
| `cannot_open` | the checker could not open any of its pages |
| `too_old` | the page was read, or the event happened, too long ago |
| `replaced` | a later claim took the place of one of its claims, or may take it: nobody has checked that one yet |
| `not_yet` | the event is still ahead. Nothing has happened, so nothing is fresh |
| `fell_with` | the signal in its `falls_with` was answered with none, about the same event |

- **What falls with another answer** (`falls_with`) falls only when both speak of the same event: they name the same claim, one that corrects it, or two that tell the same kind of event on the same day (`services/access/src/customer/same-event.ts`). A person who answers names no event, so what counts is the one the agent's answer before theirs named, which is also the one the page asked about. A none about a new product says nothing about a new manager. The points stay open until an agent answers again, with another event. Code never picks one, and an agent's own none counts the same way while its page holds.

- **An answer stands on claims that answer its own questions.** `feeds` in the team's file says which questions those are. A file whose answer names any other claim is refused.
- **Work lies in the past.** Its end comes after its start, a page was read before that end, and the end is not later than today on the customer's calendar. Times are compared as moments, so two time zones may stand in one file.

- **A "yes" to a stop rule is the one exception.** It loses only the claim that fell or was replaced, and counts while one sourced claim behind it still stands, also beside a correction nobody has checked. A brand that should have been stopped must not go on through the weakest of its proofs.
- **Every answer is kept as it was handed in** (`case_answer`), and at each score code decides which one counts. It is the newest, but an answer that fell in its check gives way to the one before it, and a proven "yes" to a stop rule stays until an agent's "no" holds in its check.
- **A person's yes or no is never replaced by an agent. "I don't know" is neither.** It closes nobody's fact and opens nothing. An agent's proof counts whether it came before or after. "I don't know" means only that this person is not asked this again.
- An active stop rule nobody could answer holds nothing up. `case:show` and the page of the case name it, because whoever decides has to know.
- `case:show` sends nobody to a person who said already that they don't know, and a case that is closed or set aside asks nobody anything there either. What is open is still said.
- A "none" needs a claim too. "We found nothing" is a sourced claim with `absent`, and only when every page looked at opened with content. Otherwise it is unknown.
- `searched` holds what was typed into a search, word for word: up to 20 lines, on any claim, beside `looked_at`. The page of a case shows them under the claim ("Aranan sözler"), so somebody else can search again. The score does not read them.
- What a person said is proof and does not get old.
- A claim nobody has checked yet counts. The score says how many of its claims are checked.

### A rule answered from a list

Nobody can prove from a web page that a brand is not on a customer's own list. So a stop rule may name a list of `profile.yaml`: `list: never_contact` or `list: clients`. Then code answers it at every score, no question feeds it, and an agent's file that answers it is refused.

- **What is looked for:** the case's name, its other names and its site. `names_from` adds questions whose claims' values are names, such as the owner's. A claim that fell in its check or was replaced does not count, and a guess can ask but never stop. While nobody has checked a correction, the old name and the new one are both looked for.
- **The same name or the same site is a yes.** Names are compared without large letters, accents and marks: "ÖRNEK-TENEKE" is "Örnek Teneke". A site is the same on any of its pages: `/tr`, `/index.html` and `?utm_source=x` change nothing. Only on a site that holds many brands, a market or a network, the whole address counts (`services/access/src/customer/site.ts` lists them). Where the rule says `stop`, only taking the name off the list lifts it. Where it says `ask`, the person's answer decides.
- **A similar one asks a person,** also where the rule says `stop`. A name is similar when all words of one stand in the other, also with an ending ("Teneke", "Tenekecilik") or as an initial ("Ö. Teneke"), when it is the same written as one word, or when one letter is off. A site is similar when one lies under the other (`shop.ornek.example`), or when its own word is the same without the hyphen or with another ending.
- The address on the list is the brand's own site. The page where the name was found says nothing about the brand.
- **Anything else is a plain no,** also with an empty list. The answer names the list and its day, and stands without a claim.
- **A person's move looks at the list of today,** without a new score. A case whose name is on it now goes no further, and a name close to it is asked about first. Setting it aside, closing it and asking the customer stay open.
- Otherwise a changed list reaches a case at its next score. Loading a team scores nothing again.

Some things only a person may look up: the official site forbids programs, and a page that copies its list can prove a yes but never a no. Such a rule has `look_up`, the address. No question has to feed it, and an agent's yes counts. An agent's no counts only when a page proves that the rule can't meet this brand ("it is a state body, and those can't go bankrupt"): it names at least one claim that is `sourced` and not `absent`, of a question that feeds the rule. "Its name is not on the list" stays refused, and so does a no on a guess alone. When the checker turns that claim down, the rule is unknown again and the look comes back. While nobody has answered it, the page of the case shows it as one short step, not as a warning: the answer's own `why`, with the rule's address where the `why` names no site, or our own sentence with the brand's name and that address where nobody answered. In the `why`, only the rule's own site is a link. A person's answer comes in with `pnpm case:answer`.

**A rule that only warns** says `warn` for a mode, in place of `ask` or `stop`: a ban of a product, a recall, a court case. It brings no points, asks nobody and stops nothing, also when a person says yes to it. Its yes is for whoever contacts the brand: `pnpm case:show` names it, and it stands on the page of the case. An answer nobody could give is not worth a line of its own. A rule answered from a list never only warns.

A rule may name `events`, as a signal does. Its yes then needs a claim with one of these events, on a day within the event's `fresh_days`. A no needs none.

What it leads to, in this order:

1. A stop rule holds and says `stop` in this mode, or a person said yes to it: **stopped**.
2. A stop rule holds and says `ask`, or the name is close to one on a list: **one_answer**, about the rule. A person's no lets the case go on. When that person doesn't know, the case stays where it is: it doesn't pass, and nobody can move it to a decision or to an outsider. The page and `case:show` say who didn't know, the page says what was found and which name it is close to. Somebody else answers yes or no, or a person closes the case.
3. Proven reaches the line: **passed**.
4. Proven and what only the customer can answer reach the line: **one_answer**, about the signal whose answer can still bring the most. One question at a time. A customer who does not know is not asked again. The page says what the points become with each answer, and how many more are needed after it when that one is not enough.
5. Otherwise **under_line**.

## The flow

`flow.card` says where the quick score leads, `flow.file` where the finished file leads, and a mode may differ line by line.

- The quick score moves the case at once. The finished file waits until every claim behind the points is checked.
- A finished file is taken only while the case is in a state of the kind `working`.
- A score moves a case that is new, working, resting or waiting for an answer. When a case waits for a decision or an outsider, or a person closed it, only a person moves it.
- A score that leads to the state the case is in already changes nothing after a check or an answer. After new work the state starts again, with a new day for its next step.
- A case that a stop rule closed names the claim it stands on, unless code found the name on a list. When that claim falls and another still stands, it stays closed and names the other one.
- A case that a stop rule closed opens again when the rule no longer holds, for example after the checker turned its claim down.
- An open state always has a next step, a day and an owner. If nobody on the customer's side answers for the topic, it is our person for daily work.
- **A day the state sets is a working day.** A weekend or a public holiday moves it to the next one (`services/access/src/customer/days-off.ts`: Turkey's fixed holidays, and the moving ones to 2030 as the Presidency of Religious Affairs lists them). A day a person typed stays as typed.

## What the workspace reads

The customer's workspace (`workspace.md`) shows a team by these parts of its file. Each may be left out: then the service works it out from the rest, so an older version still opens. None of them changes what an agent is asked, but for `on: false`.

- `about`, and `does` on an agent and a mode: what it does, one sentence.
- `services`: what the company sells. An opening line named in `front.brief.service` says which one fits a case.
- `places`: families of places, each with its `hosts` or its paths on the case's `own` site. A page belongs to the place that fits it closest. `required` counts for how well a case is known. `access` other than `open` needs a `reason` a customer can read. No places: each kind of source is one.
- `stages`: the team's line. A stage names the `states` that stand in it, and its `gate`. No stages: a new case, the first look, research, check, score, decision.
- `gates`: what must hold before a case goes on. `after` is a stage. See `workspace.md`, "Gates".
- `decisions`: the buttons of a case that waits for a decision. `to` is a state, and a closed one needs a `result`.
- `outputs`, `limits.run_usd`, `month_usd`, `files_month`, `on_limit`, `depth`: what comes out and what it may cost. The month of the product stands above them.
- `front.brief`: which opening lines are the reasons, the argument against, the unknown, the service and the first contact.
- `on: false` on a question, a place, a service or an output: the company switched it off. It stays in the file, so it can come back. A question that must be asked can't be switched off.
- `own: true`: a question the company wrote. It feeds no signal and is no must. `needs`: only a record of the company's own holds the answer, and this product would open it.

A version made for one run (`for_run`) is never a team's newest one: no other case is read by it.

## Two grades

The checker gives every finding that holds two grades, and says them apart (`checks/1`: `source_grade`, `fact_grade`).

- **How good the source is:** A an official record or the thing itself where it lives, B a newsroom or trade body that asked for itself, C the company about itself, D a site that copies others, or customers' words, E one that was wrong before or sells its entries, F nobody can say who is behind it.
- **How sure the fact is:** 1 a second source that doesn't depend on the first says the same, 2 one source that must know says it definitely, 3 only the one who gains by it says so, 4 something speaks against it, 5 a better source says the opposite, 6 nothing to judge it by.

**Code only lowers.** Two pages that share three long sentences are one text printed twice: neither confirms the other, and a 1 becomes a 2. The rows with the same text are named in `same_text_as`.

**A finding is weak** when the fact is 3 or worse, or its source is D and nobody else says it, or E or F. A point whose only ground is weak does not count (`held_back: weak_grade`), and the page says so in words. A stop rule whose only ground is weak doesn't end a case: it asks a person. A finding nobody graded counts as before.

## The other view and the ideas

All of this may be left out. A team without it runs as before.

- `agents` may name a `sceptic`, and `ideas` together with `attack`, each with its own instructions.
- `stop_rules[].view: against`: the sceptic answers this rule, not the researcher. When the other view outweighs, the case waits with **the one question that would change it.** A person answers no: the case goes on and is counted again. Yes: it closes.
- `questions[].compares: true` with `answer: name`: the answers are other companies. The report puts them side by side.
- `outputs[].made_by: write` or `ideas`: the part of a run that makes it. Switched off, the part isn't called. An output `rapor` without it is the writer's.
- `opening_lines` named `means_<part>`: what a part of the report means for the reader, one sentence.
- `claims/1` may carry `places`: `{place, state, reason}` for what a researcher saw of a place without opening a page, `not_there` or `person`. Anything else is written by code.

## Opening a case

A second case for the same subject is found before it opens, by the comparison of the lists above. The team's file says what makes two of them the same, with `same_case`:

- **`site`**, also when it is left out. For brands and companies. The same site is refused, whatever page of it: another brand of that site is opened without an address.
- **`page`**. For places, calls and other things of which one site holds many. The same page is refused, and what a link carries about its campaign (`utm_source`) does not make another page. Two pages of one site are two cases. The page and its whole site are only similar.

The same name, or a similar name or address, is asked about: `--same-name` says that it is another one. A file that is handed in must name the case's own site, or its own page. An address on one of the customer's lists is compared the same way.

## A second look

A later file adds its claims to the case, and the newest answer to a question or a signal counts. A tie, a signal and a stop rule may name a claim that is in the case already, by its number: `{"from": "a", "to": 14, "kind": "corrects"}`, `"claims": ["a", 14]`. On the page, a claim that corrects another takes the place of that one alone. New claims that correct nothing count as the whole question answered again, and every earlier claim of it goes behind a click. **A run is one look, however often it hands in:** its own claims stay beside each other, and only one that corrects another takes a place. An unknown makes room for whatever the same run finds out later.

**A later claim takes the place of an earlier one only when it holds.** What a person said holds at once, what an agent wrote when the checker says so:

| The later claim | The earlier one | Points on it | Stop rules and lists |
| --- | --- | --- | --- |
| was not checked, or its page did not open for the checker | is in doubt | none | both count |
| holds | is gone | none | only the new one counts |
| fell in its check | stands again | come back | only the old one counts |
| is unknown: nothing was found, or the page did not open | stands as before | stay | the old one counts |

A claim that is in doubt or gone has no place under "why now". An answer that stood on one that is gone is unknown until a file answers it again. What a person said is never corrected by an agent: the file may only say that the two conflict.

## The reading

A file full of true sentences doesn't say what they mean for the customer. So a third agent, the writer, reads the claims that stand and writes one line for each opening of the team's file (`front.opening`), and one for each part of the file it has something to say about. The example is `reading.json` beside the sample team.

- **A line rests on claims and names them by number.** They must stand today: a claim that fell, that nobody has checked, that the checker could not open, that a later one replaced, that was erased or whose own ground is gone carries no line. What nobody could find out may carry one, a guess alone may not. A line about a part names at least one claim of that part.
- **It brings nothing new.** A number in it must stand in a claim it names, or in a line of `profile.yaml` it names in `profile`. No person's name stands in it: whom to call stands in the claim itself, where an erase finds it. Whether the sentence follows from its claims, only a reader can tell.
- **It is marked as our reading and gives no point.** It is saved as a guess about the question `reading_<key>`, tied to its claims with `rests_on`, so no question of a team may begin with `reading_`. The score and the state stay as they are.
- **The page takes a line back by itself** when a claim it rests on falls, is replaced or is erased. The ground is followed all the way down: a line on a guess goes with the page under that guess, also when nobody has checked that page or the checker could not open it. The newest line about a thing counts, never an older one in its place.
- **The lines of `profile.yaml` it names are kept with it,** by key (`case_claim.profile_lines`). The page shows their words as "Sizin hakkınızda", with the address the profile gives.
- **The page shows a line only when the checker says that it holds.** So a line that was handed in by a command needs a `checks/1` too, with its number. Until then the page says that it waits, and a line that fell is taken back. A run does this look by itself ([case-run.md](../case-run.md)).
- A part with nothing to say is left out. The command names the parts that have no line.

## A case as a file

`case:write` writes the case with its claims, checks, the answers as they were handed in (`said`), scores, states, log lines and the versions of the team it used, all from one moment. It refuses a place inside this repository, also through a link or dots behind one. `case:read` puts it into another database with its own times and writers. Written out again there, it is the same file, letter by letter, but for numbers that were taken.

- Load the customer first. People stand in the file by id only.
- `case:read` signs in as the owner of the tables (`DATABASE_URL`), because no service may set a time in the log. It only adds. A case that is there already is refused, and so is a second case of the same address.
- **Every machine counts from 1.** When the case's number is taken there, it gets the next free one, and the command says so. So do its team versions, all of them together and in their order. Everything points at ids, so nothing else changes. The newest version is the one loaded last, whatever its number is.
- **Every case has to fit the newest team there.** New work uses that version, so it must know the state and the mode of the case that comes in and of those that are there. If it doesn't, nothing is saved, and the command says which case and which word.
- A file from before migration 0097 has no `said`. It gets the answers its last score rested on.
- **An erase does not reach a written file.** See "The two erases".

## The page of a case

`case:page` makes one HTML file from a written case and the customer's folder, which holds the names of the people. It needs no database, asks nobody for anything, and has no script. It is an export to look at: the line at the top says the minute it was made.

- **First the reason, then the one thing to do:** the sentence of `front.reason`, the team's word for how the score ended, and the question when an answer is missing. After that the points in one line, with what they mean: out of how many, from which number on we would call (or, while an answer can still bring it there, that what a call needs stands below), how many answers are open and how far the points can still go. Then why now, whom to talk to, the writer's opening, the stop rules of `front.rules`, and the next step with its day and its owner. A case that is stopped or closed shows no reason, no opening and nobody to call.
- **Each answer has one place.** The part of the file named in `front.now` or `front.contact.part` stands with the answer above, and the file leaves it out. Under the line nothing above speaks of them, so both stay in the file.
- **A warning stands above all of that,** right under the headline and in the only red on the page: what a rule with `warn` found, with its day, its source and the rule's `look_up`. Only what the checker saw stands there. A yes nobody has checked yet is said lower down, with its mark. Where nobody could tell, the step before the first contact shows the answer's own `why`, because the right official list hangs on what the brand sells, or else our own sentence with the rule's address. Without an address it stays quiet, among the other rules.
- **Under the line has two endings,** worked out from the two numbers each score keeps. When the possible points are under it too, the answer is the team's `under_line`. When only the proven ones are, we know too little, and the answer is `too_little_known`. Then up to three looks follow (`src/customer/looks.ts`), the most points first: what to look at, the page to open, and the points that hang on it. Only when they reach the line together does the heading say that they can change the decision. A signal with a `customer_question` shows that question. For any other the claim's own sentence stands there, because it says what a person should look at and where. The page is the one that sentence names, or the one the checker couldn't open, never just one that stayed shut for us. **It is a link only** where we have been (it stands under the claim's `looked_at`), on the brand's own site, or on a site one of us wrote down: in the team's file or on the list. Nobody checks what an `unknown` says, and a page we read may have put a name into it, so any other site stands in plain words. A page made by command knows the team's file and not the list. A signal without a question of its own whose claim names no page is no look. Several signals that wait on one claim are one look. In both, everything a call needs waits in one row, "if you want to call all the same", and the next step stands above it.
- **A case that a rule stopped** shows the rule, the reason, the customer's client it speaks of as `profile.yaml` has it, and the facts. No points, no open questions and no rules nobody looked at.
- **An old page about who sits where says its year.** Twelve months after its date, a sentence under a question with `about: person` has the year beside it.
- **The box holds every question the customer's people can answer,** today's open and the others one click away. Each names all its answers, also the one that is counted already, with the points after it and what follows: the line is reached, how many other answers have to come out well too, or where the case goes. Under a question stands the event its counted answer rests on, with its day, and the names of `names_from`. A question that is enough alone is marked. When none is, one sentence says how many it takes. The box ends with who waits for the answer, or who has to give it, and the last day. The next step isn't said a second time then. **A question about a stop rule** says first what was found, with the customer's client the reason speaks of and that client's site, and then asks whether this keeps them from working with the brand. It never asks whether the fact is true, because a yes closes the file. The questions about the points stand under it ("Engel değilse") when they could still bring the brand to the line, so one sitting is enough.
- **A closed case, or one that is set aside, asks nobody anything.** Set aside, the headline says that.
- **Points that can fall are not painted as proven.** An agent's half on a question with a `customer_question` can go up and can go to nothing. So can points with a `falls_with`, while nobody has said the last word to that question. The line of the points says how far they can fall and rise, all together, and the answer that takes another one's points along says so before it is given.
- **What the checker writes for us stays with us:** "Kişi etiketi eksik." and "Kişi hakkında fazla bilgi." at the beginning of `saw` are left out.
- **Whom to talk to is three lines:** the agent's advice (its newest guess), the person that rests under it, and the way it names, a number or an address whose `value` stands in its text. Everything else about them waits behind one click. An agent's guess there is marked as our advice, but one under a question with `about: person` stays a guess. **A phone number in a claim can be tapped** (`src/customer/phone.ts`).
- **No name found** is said where the name would stand.
- **Unknown is unknown everywhere.** A case nobody has looked at says so. A part in which nothing is known shows no 0. When nobody could answer whether something new happened, "why now" says that, not "nothing". What nobody could find out about a stop rule stands above the score, with why it stayed open. An answer that is held back never shows its old sentence as if it held.
- **Then the score,** each part with its points. Opened, each question stands before its points and its answer, the agent's own `why`. What the team's file calls full, half and none waits one click further. They add up to the total on the page. An answer that was held back says why, a rule that is switched off says so.
- **Every reason opens,** with its page and its words. **A claim is printed once,** where the page names it first. Everywhere after that, and under another claim, a link leads to that place and opens it. **From there a link leads back** to the line one came from. The browser does the opening, without a script: tried in Chromium, not yet in Safari. In a browser that can't, the link does nothing, and the claim still opens in its place.
- **What was replaced leaves the main place.** Under a claim stand only those that rest on it and still count. An older one says itself what it rested on.
- **A second source stands inside the claim it confirms,** and no list counts it again. **Two claims that contradict each other stand together,** in one line that says so.
- **That a line held in its check is the rule,** and nothing says so. Only one that didn't hold, or that nobody has checked, has a word about it.
- **What a person said goes by who said it,** never by the question's key. "Sizin söyledikleriniz" holds the words of the customer's people, "newworker’ın ekledikleri" those of ours.
- **Then the file,** in the order of `file_parts`. A part is one line, the writer's or else its first fact, and the others open together on one click, with their number. A claim opens on a click and shows its page, the words on it, both days and what the checker saw. A claim nobody has checked, a guess, a test answer and a contradiction are marked where they stand. In a part, what was not found, what fell in its check and what an earlier look said wait behind their own click.
- **The sites we stayed out of** stand at the end of the file, behind one click: each with the reason, the sentence of its terms that forbids it, the page that sentence stands on and the day it was read (`src/customer/shut-sites.ts`). The brand's own site is said first, before the file, because then everything on the page rests on other sources. It is worked out from the pages the case asked for and what stands in the terms today: a site that has opened since is left out. A page made by command has no database, so it names none.
- **A file nobody could read is one for a person to look at.** Its pages may be pictures, all or some, or no program of ours can open it ([page-reader.md](../page-reader.md), "A PDF"). It stands with its link among the things to look at before the first message, and where nobody calls yet, in the open before the file. It never reads as "nothing was found".
- **The day of an event is printed from its field,** `happened_on`, before the claim's text. So the text doesn't repeat it.
- **Last the history,** what agents and people did, at the hour the work was done. An agent stands there as a program ("yazılım"). The file says that hour (`work.ended_at`), and the log keeps it beside the time the file came in. Where only the second one is known, the page says so. A rule's own step stands with the act that caused it. When the points moved, it says which part, from what to what, and the reason of that answer. The same step several times within a minute is one line, and no step is later than the page.

The page holds a customer's work. It is written outside this repository only, and only over an older page of the same case. The words around the team's own are Turkish.

## The two erases

Both sign in as the owner (`DATABASE_URL`) and step into the erase right, which no service holds. Only one of ours can do them (`--by ours:<id>`), and there is no way back.

**A person out of a case:** `pnpm case:erase-person <case> <label> [--name <name>]… --by ours:<id>`

- Every claim with the label loses its words, its value, its quote, its page's address and title, where it looked and what it searched for. The row stays, so the history still adds up. What the checker saw of it goes, and why an answer that rested on it was given.
- The words of every page the case read go too, whoever stands on them ([page-reader.md](../page-reader.md), "What is kept").
- Then the name is looked for in every other text of the case: the claims without the label and what they searched for, what the checker saw, the reasons, the next steps, the titles and addresses of the pages it read. `[…]` takes its place, and an address loses its path. The name is the value of the person's own claims, whatever their question asks, without the job beside it. If none gives it, type it with `--name`. The e-mails, accounts and phone numbers in the person's own claims are looked for the same way.
- **It finds a name however it is written,** with small or large letters, with or without Turkish marks, with an ending, and as one word in an e-mail or an account.
- **A part of the name alone,** such as a surname with an ending or in an e-mail, may be a plain word or somebody else. So it is only reported, with the claim's number. Read it, and run the command again with `--name` for that word. A part with a small letter is reported apart, because it mostly is a plain word. "Nowhere else in this case" is said only when neither stands anywhere, and no word of the name was left out.
- **Two kinds of words are left out by themselves,** because too much else reads the same: one that the brand's own name has too, and one of one or two letters. The command says so, and names the claims where such a word stands with a large first letter, in an e-mail, an account or a page's address. Not counted are the brand's whole name, when it has more than one word, and the name of a site. Somebody reads those claims. Where the word means the person, run the command again with `--name` and the words that stand there, such as the title after the name.
- **It works in one case.** Labels belong to a case. It says which other cases of this customer hold the name, and each is erased by the same command.
- The log gets a line for the erase, with the label, and one for each row it changed. No name.
- A score is not made again. Points that rested on an emptied claim go at the next one, and the writer's lines on it leave the page at once.
- The case's own name, address and fields, and the team's versions are not changed. If the name stands there, the command says so.

**A customer with everything it has:** `pnpm customer:erase <customer id> [--short <its short name>] --by ours:<id>`

- Without `--short` it counts the rows and erases nothing. With it, the customer must be `ended` first (`customer.yaml`, then `customer:load`).
- Every row goes, the log too. So the lines the command prints are the only record that it was done, when and by whom: keep them. Our own people stay.

**What the server remembers.** PostgreSQL keeps samples of each column's values for its planner, which only its own account can read. Both commands renew them at the end, so the old words go. A table with no row left keeps its last sample until it has rows again.

**By hand after both:** delete the written cases, their pages and, for a customer, its folder. The database provider's own history holds the old rows until its window ends.
