# The page reader

How the customer research team opens a page. Code: `services/access/src/pages/`. Settings: `config/pages.yaml`. Nothing calls it yet: the runner of the research team will.

It sends one plain request and reads what comes back. There is no browser in it, so nothing on a page runs. It presses nothing, fills nothing in, signs in nowhere and keeps no cookie. A browser opens strangers' pages with a whole program of its own. It comes back when it has a container of its own, away from our keys.

## Which pages it opens

In this order, before the page is asked for:

1. **Is it an address?** http or https, a name and not a number, no password, no port.
2. **Is the site closed?** Closed for good are the hosts in `config/pages.yaml`, those in the team's own file (`closed_hosts`), and every site whose line says `closed`.
3. **Has somebody read its terms?** `ask` means nobody opens it until we asked and got a yes, not for the first brand either. A site without a line may be opened for one brand. Before the second one somebody has to read its terms and write the line. The brand's own site needs none.
4. **What does its robots.txt say?** It is read first, once for a site, and every name in `robots_names` has to be let in. When it can't be read, the site stays shut. When there is none, it is open.

When the address leads somewhere else, 1 to 4 are asked again for that place. If the answer is no, nothing of the page is kept.

After a refusal it never tries another name or another way in. Between two requests to one host it waits a second.

## What it says

| `opened` | What it means | In a claim |
| --- | --- | --- |
| `content` | The page was read: its text, its title, the day it gives for itself, the links in its menu and foot, the channels it names, and the films that stand on it | `content` |
| `refused` | The site said no: an error, or a wall that asks for a person | `refused` |
| `empty` | It opened and showed less than 80 characters. `needs_browser`: a script would write them. `not_a_page`: it is a file, such as a PDF. `no_words`: there are none | `empty` |
| `shut` | We did not open it, and `why` says for which of the reasons above | `refused` |
| `failed` | Nobody refused: the line broke, it took longer than 45 seconds, or our run was stopped. It may be tried again | not opened |

A page that can't be read is never "there is nothing".

What stands behind a tab is read, because a visitor can open it. What a page hides from its visitors is left out.

## What it can't see

- **A part that only a script writes.** When the rest of the page has words, the page says `content` and nothing says that a part is missing: a list, a counter, a row of proposals. So "it does not stand on the page" can't rest on this reader alone.
- **Capital letters that only the page's style makes.** It gives the words as they were written.
- **How long a film is, or from which day.** A film is named with its address and the heading above it.
- **Files.** A PDF says `not_a_page`.

## What it can't reach

It looks up each name itself and connects to the very address it looked at. Nothing private and nothing on this machine, also when a page leads there. It reads 5 MB of a page, counted after it is unpacked, and keeps 200,000 characters. `cut` says when there was more.

## Orders on a page

What stands in a page or in a robots.txt is data. Of a robots.txt only its rules are used, and none of its words go any further. Words on a page that tell an agent what to do come back as text of that page and change nothing about what is opened. That the agent doesn't follow them is the runner's part, and gets its own test there.
