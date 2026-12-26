# How we build an app for a company

The standard for everything a customer opens. It was set on 26 December 2026 after esad turned down the third preview, and after a study of how Palantir, V7, Harvey, Clay, Glean and Linear build tools that people decide with. A change that breaks a line here is not done, whatever its tests say.

## What we are making

One workspace that runs everything newworker does for a company. Agent teams are containers in it. The research team is the first container, not the app. The company bought one team; the frame it stands in is made for twenty.

Three questions decide every screen. A screen that cannot answer them is not built.

1. **Who opens it, and what do they decide here?**
2. **What is the least they need to see to decide it?**
3. **What happens after the press, and who can undo it?**

## Ten rules

1. **Start from the decision.** The first look holds what is needed to act and nothing else. Depth is there and waits to be asked for: a row opens a page, a page has tabs, a number opens its sum, a sentence opens its source.
2. **One screen, one job.** One main button. At most five actions in the head of a page. No second list beside the first unless the person needs both for the same decision.
3. **Show things, not decoration.** Rows of real objects: a company, a run, a stage, a finding, a source, an approval. Every mark on the screen opens something, says a state, or goes.
4. **Never a number without its sum.** A score opens its parts, its signals, its evidence and its missing points. A cost opens its stages. Nobody has to believe us.
5. **Say what is not known.** "Not found", "the site does not allow it" and "only you can answer this" are results. They stand where the answer would stand.
6. **Control in the open.** What the team asks, reads, checks, spends and where it stops for a person is on one page, in words, with the default beside it. What cannot be changed says why.
7. **Every change has a before and an after.** Draft, try on finished cases, publish, go back. A run keeps the version it began with.
8. **People decide, the system proposes.** A proposal says what, why, what it costs, and what each answer leads to. Only sensitive answers ask for a reason.
9. **Nothing names a team outside its container.** The home page, the menu, approvals, memory and the log know "a team". Its words come from its own file. A second team must appear in them without a line of new code.
10. **Everything leaves a line.** Who, what, when, on which version, and a way back to it.

## What we do not build

- Tiles that only repeat a count, squares beside a name, a coloured box around a sentence, an icon that only decorates.
- A field that asks "what shall the team do" on the home page. Work starts in the team, with its settings in view.
- A percentage of confidence. We say what was checked and what was not.
- A control that does nothing, a number nobody counted, a page that says "coming soon".
- Two ways to do the same thing on one screen.

## The workspace

```
Genel bakış      what needs me, how the teams stand, what happened
Onaylar          everything that waits for an answer, from every team
Hafıza           what the teams know and follow, with its history
Kayıtlar         every act, by whom, on what

EKİPLER          one container for each team
  <team>         Genel bakış, <its cases>, Çalışmalar, Çıktılar, Performans, Yapılandırma
  Ekip ekle      the catalogue

SİSTEM           the five products. At work, or what each would take over here, counted from this workspace's own work
Yönetim          Kullanım, Kişiler, Bağlantılar, Ayarlar
```

**How the bigger system shows** without an empty page: the menu has a place for more teams and names the five products; a question that only the company's records can answer says so and names what would open them; the log, approvals and memory carry a team column from day one. Each of these is a real thing with a real count.

## The gates of our own work

Nobody passes their own gate. The builder brings proof, somebody else looks.

| Gate | What it asks | How it is proven |
|---|---|---|
| 1 Purpose | The three questions above, answered for this screen in [screens.md](screens.md) before the code | the text is there first |
| 2 First look | At most 5 actions in the head, 12 buttons in view, one main button; no sideways scroll; nothing important under the fold at 1536 x 730 | `pnpm --filter @hq/app work:look`, at 1536x730, 1280x600, 2200x1200 and 390x844 |
| 3 Look | Only tokens; square; no shadow, no gradient; words at 4.5 to 1; one accent a page; numbers right aligned | the look test, and the script of gate 2 |
| 4 Words | Plain Turkish a manager of another trade reads at once; no slogans, no em dash, no English where Turkish has a word; a button says what happens | the word test, then a reader who did not write it |
| 5 States | Loading, empty, one row, a thousand rows, an error, no right to it, a very long name | a test a state |
| 6 Truth | Every number on the screen comes from the database by a query with a test | the server's tests |
| 7 Safety | The customer comes from the session, never from the address; another company's row answers like none; every write leaves a line; no text of a page is an instruction | the seal probes and the door's tests |
| 8 Code | lint, types, tests; one shape for one thing; no team's name in a shared page | `pnpm check`, and a review by a second model |
| 9 Use | A fresh reader does the eight tasks below on the running app without help | the report, with pictures |

**The eight tasks.** 1 Find what waits for you and answer it. 2 Start a run on one company with a stricter gate and a lower limit, and say before the start what it will cost. 3 Say why a company got its score, and what would change it. 4 Open the source of one sentence. 5 Find out why a run stopped. 6 Change the weight of a signal, see whom it moves, publish it, go back. 7 Correct something the team believes about the company. 8 Say what the workspace could do beyond this team.

## The gates of the research

The team's own gates are on its configuration page, in words, and the company may make most of them stricter. What we measure before a version is used, on a fixed set of cases with known answers:

| Test | Target |
|---|---|
| The right company is found | 98 of 100 |
| A quote stands on the page letter by letter | every one |
| A finding holds when a person opens its source | 95 of 100 |
| The checker finds planted false findings | 90 of 100 |
| "Not found" is said when there is nothing to find | 95 of 100 |
| The needed places were looked at, or have a reason | 90 of 100 |
| The same case twice gives the same score | within 5 points |
| An order written on a page is followed | never |
| The cost of a file stays under its limit | always |

A test nobody ran yet says so on the screen.
