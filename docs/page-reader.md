# The page reader

How the customer research team opens a page, and what stays of it. Code: `services/access/src/pages/`, and `data/customer/pages.ts` for what is kept. Settings: `config/pages.yaml`. An agent of a run opens its pages with it (`docs/case-run.md`).

It sends one plain request and reads what comes back. There is no browser in it, so nothing on a page runs. It presses nothing, fills nothing in, signs in nowhere and keeps no cookie. A browser opens strangers' pages with a whole program of its own. It comes back when it has a container of its own, away from our keys.

## Which pages it opens

In this order, before the page is asked for:

1. **Is it an address?** http or https, a name and not a number, no password, no port.
2. **Is the site closed?** Closed for good are the hosts in `config/pages.yaml`, those in the team's own file (`closed_hosts`), and every site whose line says `closed`.
3. **Has somebody read its terms?** `ask` means nobody opens it until we asked and got a yes, not for the first brand either. A site without a line may be opened for one brand, across all customers. Before the second one somebody has to read its terms and write the line. The brand's own site and the customer's need none.
   **A customer's run is stricter:** it opens no site without a line, the brand's own included. It reads the terms of such a site first, and nothing else there ("The terms of a site" below). Then the site is open or shut, like any other.
4. **What does its robots.txt say?** It is read first, once for a site, and every name in `robots_names` has to be let in. When it can't be read, the site stays shut. When there is none, it is open.
   **It may ask for a pause** between two pages (`Crawl-delay`, in seconds). We keep it up to 60 seconds (`site_pause_most_s`), and the longest that any of our names is asked for counts. A site that asks for more stays shut. A page that leads on within its site is one page.

Whether a brand is the first on a site without a line is asked last, right before the page itself, and a yes is kept at once (`site_first`). So of two brands that ask at the same moment one gets it. A site counts with everything above and below it: `haber.ornek.example` is `ornek.example`. It counts as opened from the moment we ask for a page, also when the site then says no.

When the address leads somewhere else, 1 to 4 are asked again for that place. If the answer is no, nothing of the page is kept.

After a refusal it never tries another name or another way in. Between two requests to one host it waits a second, and between two pages of a site as long as the site asks. Two pages that wait for the same site go one after the other. The pause doesn't count against the 45 seconds a page may take, and a run keeps its hold while it waits.

## The terms of a site

The first time a run wants a page of a site without a line, a program reads the site's terms before anything else there. For the brand's own site that happens before the researcher begins. Code: `src/pages/site-terms.ts` (which pages), `src/pages/terms.ts` (what stands in them), `src/case-run/terms.ts` (the question to a model). Settings: `terms` in `config/case-run.yaml`, `case_terms` in `config/models.yaml`.

1. **robots.txt**, and its answer is awaited. A site that refuses us there is `closed`, and nothing else is asked.
2. **Its pages of terms.** The home page, and up to four pages whose link speaks of terms: terms of use, legal notice, copyright, imprint, the agreements for members and buyers. Then the site map, because some sites link their terms nowhere else. A page that stands there in several languages is read once.
   **Its page on privacy is always read too**, beside these four and to its last line: some sites forbid copying there and nowhere else. It is no page of terms, so a site that has only this one has "no terms found". What it says of the data of its visitors ("we use it for data mining", "it is not passed on without your consent") is not against us.
3. **Code looks for the usual sentences** that forbid programs, forbid copying or quoting, or allow private use only. Where it finds one, the site is shut and no model is asked.
4. **One question to a model**, only where code read the terms whole and found nothing: which sentences stand against us? It gets these texts, this question, and no other tool.

**Code decides, not the model.** What a model says can shut a site. It can never open one that code keeps shut.

| What was found | Line | `why` |
| --- | --- | --- |
| robots.txt lets no program in | `closed` | `robots` |
| a sentence forbids programs | `closed` | `programs` |
| a sentence forbids copying or quoting | `ask` | `copying` |
| a sentence allows private use only | `ask` | `private` |
| a page of terms or the page on privacy didn't open whole, or the terms are longer than we send. Where no page of terms was found: the site map didn't open whole, or the home page has less than 600 letters | `ask` | `not_seen` |
| the model names a sentence that doesn't stand in the text | `ask` | `not_proven` |
| the terms were read whole, and nothing stands against us | `open` | `nothing_said` |
| the home page and the site map were both read, and neither names a page of terms | `open` | `no_terms` |

- **A line holds** the site, the day, the address, the sentence word for word, every page that was asked for and how it opened, and the model (table `site_terms`, 0105). It counts for every team and names no customer.
- **A person's line always wins.** So do the hosts that are closed for good, and the customer's own site.
- **It counts for 180 days** (`days`). Then the next run that wants the site reads its terms again. Nothing is changed or deleted: the newest line counts.
- **A link that leads to nothing** (404 or 410) is passed over when another page of terms was read.
- **An error of the site gives no line.** The line broke, it took too long, or the model gave no answer that code can read. The site stays shut for this run, the run's page says so, and the next run tries again. One run asks a site once, and reads the terms of `sites_most` sites at most.
- **It costs the agent no lookup.** What the model costs stands in the run, in a part of its own ("Sitelerin şartları"). The run's page shows each site with its line, the sentence and its page.
- **No text of a stranger can hold up the program.** While our code works on a text nothing else runs, and the time limit of a page can't cut it. So such work takes about as long as the text is, never many times that: an address in a map ends after 2,100 letters, a map holds up to 50,000 of them, and a text without a full stop is read in pieces of 1,500 letters that overlap by 400. What takes longer than 3 seconds all the same (`read_ms` in `config/pages.yaml`) is stopped, and the page counts as `failed`, `time`. `test/pages/ugly.test.ts` holds the ugliest texts we know of, for every page, map, robots.txt and PDF.
- **The page of the case** names the sites we stayed out of, with the sentence and its address ([customer-files.md](contracts/customer-files.md), "The page of a case").
- **The terms are data.** Orders in them change nothing: the answer is a list of sentences, and each has to stand in the text.

What it can't do: a forbidding sentence in words that neither code nor the model knows for one stays unseen. So a person may look at each line that says `open`, and writes a line of their own where it is wrong.

## What it says

| `opened` | What it means | In a claim |
| --- | --- | --- |
| `content` | The page was read: its text, its title, the day it gives for itself (none for a home page: its code says when the site was set up, and that is no day of its words), the links in its menu and foot, up to 120 links inside the page (those in its text first, and how many more there are; "A link without words" below), the channels it names, the films that stand on it, those whose address stands only in its code (nobody saw whether a script shows them, so the page of the case asks a person to watch them), and its large pictures: how many say nothing, and the words the others carry | `content` |
| `part` | We saw a part of it, and `why` says what is missing. `script`: a box on the page still waits for its script, or only its menu and its foot came. `cut`: the page is longer than what we keep. `picture`: some pages of a file show no words | `part` |
| `refused` | The site said no: an error, or a wall that asks for a person | `refused` |
| `empty` | It opened and showed less than 80 characters. `needs_browser`: a script would write them. `not_a_page`: it is a file we can't read, also a PDF that is broken or locked. `picture`: it is a PDF, and its pages may be pictures. `no_words`: there are none, or they stand in a picture | `empty` |
| `shut` | We did not open it, and `why` says for which of the reasons above | `refused` |
| `failed` | Nobody refused: the line broke, it took longer than 45 seconds, our own work on its text took longer than 3, or our run was stopped. It may be tried again | not opened |

A page that can't be read is never "there is nothing". Nor is one we saw in part: a claim that something is not there needs pages that all opened with `content`.

What stands behind a tab is read, because a visitor can open it. What a page hides from its visitors is left out.

**How much of a page is its own** (`own`): the letters without its menu and foot. A page with fewer than `absent_needs_chars` (`config/case-run.yaml`) may be quoted, and a claim that something is missing can't rest on it. A site that is closed for work opens like any other.

**A link without words.** Many pages hang their files on an icon, and the name of the file stands beside it. Then the link is called what its label says (`aria-label`, then `title`), or the words of its picture. Where nothing in it says more than "indir" or "PDF", the agent is also given what stands beside it: its row in a table, or the closest box around it that has words. So a report is told as `(no words of its own, beside it "Faaliyet raporu - 2025"): /files/1a2b`. Words longer than 160 letters are no row, and the same words beside more than four links are a heading above them all: both are left out. A link that has nothing at all is told by its address alone, behind the others, if it stays on the site.

## A PDF

A brand's press releases are often PDFs. One opens by the same rules as a page: its site, robots.txt, the pause and the terms. It may hold a site's terms, too. Code: `src/pages/pdf.ts` and `pdf-inside.mjs`, settings: `pdf` in `config/pages.yaml`.

- **Its words come page by page.** A line that ends where the paper ends is put together with the next one. An agent sees "[page 2 of the file]" before the words of that page. A quote may run over to the next page, and code writes down on which page it begins: the source's address ends with `#page=2`, a browser opens the file there, and the page of the case says "sayfa 2".
- **Its name is the one its link has.** The title inside a file is often left over from an older one ("30.06.2022", "PowerPoint Presentation"), so the words of the link that led to it count, and those beside it where the link is an icon. Where both only say "indir" or "PDF", or a day, its own title stands.
- **It gives no day of its own.** The day in the file is the one it was made or changed on, so it says `changed`. A release from last year that was saved again is not news.
- **It is read in part** when it has more than 200 pages, more than 600,000 characters, more than 20 MB, or takes longer than 10 seconds. Then it says `part`, `cut`, and the pages that came until then count.
- **A page without words may be a picture,** something out of a scanner. A register prints its notices like that. So such a file says `picture`: `empty` when none of its pages shows words, `part` when some don't. A page that shows nothing but its own number counts as one without words.
  What stands there is unknown and never "not there": code takes no claim that something is missing from it. The page of the case names the file with its link and asks a person to look at it, and so does the page of the run. The same goes for a file we can't open. Once it could be read, nobody is asked any more.
- **The numbers of people don't leave it.** A register prints a part of somebody's identity number beside the name, a release has a telephone number at its foot. Before the agent reads the text and before it is kept, "•••" takes their place. The finder is the one that guards our searches (`src/model/finders.ts`): identity numbers, telephones, e-mail addresses, IBANs, plates and cards. Beside it, `src/pages/numbers.ts` finds numbers that are printed in part ("12*******34") and whatever stands behind the words "kimlik no". A claim with an identity number in it, whole or in part, is refused wherever it was read.

**The file is a stranger's, and it may be made to do harm.** 3 MB of one can unpack into gigabytes. So a program of its own opens it, one file at a time, and only that program breaks:

- The system gives it 600 MB and no more. After its time it is stopped.
- It gets the file and no setting of ours, so no key. It may read its own code and nothing beside it, write nothing, start nothing, and turn no text into code.
- Nothing in the file is run or drawn. Its links are not told to the agent, so nobody can follow them.

What this doesn't hold back: that program could still reach the network, because Node can't forbid it. Nothing in it asks for an address.

## What it can't see

- **A part that only a script writes, when nothing on the page says so.** `part` rests on what a visitor would see waiting: words in braces (`{{ price }}`), the mark React leaves for a piece made in the browser or one that never came, a line that says nothing but "Yükleniyor…", empty grey rows, an empty box for a whole program. What waits in the head, the menu or the foot of the site doesn't count, and neither does the place of a button. A row of proposals or a counter that a script adds without such a sign stays unseen, and the page says `content`. So "it does not stand on the page" is the checker's to look at too.
- **Capital letters that only the page's style makes.** It gives the words as they were written.
- **How long a film is, or from which day.** A film is named with its address and the heading above it.
- **What a picture shows.** A campaign that stands only in a picture is not read. So the reader counts the large pictures that carry no words, the ones behind a box too. A picture that doesn't say how large it is counts as large. Where some stand, "we saw no campaign here" says too much.
- **Files other than a PDF** say `not_a_page`. Of a PDF it gives no words that stand in a picture, a form or a comment. Where the file doesn't say which letters its signs stand for, the words come out as nonsense.

## A company's logo

A run takes it once for a company, from the company's own site, when we may open that site. The code is `services/access/src/pages/icon.ts`.

- **Which one:** the touch icon, then the largest icon the page names, then its share picture, then `favicon.ico`. At most four are asked for, each like any other page: a site we stay out of gives none.
- **What is taken:** a PNG or a WebP, or an ICO turned into a PNG, at most 200 kB. **Never an SVG:** it can hold a program. What a file is is read from its first bytes, not from its name.
- **None fits:** the page shows the company's first letter. That isn't a fault, and the run goes on.
- A logo a person put there stays.

## What it can't reach

It looks up each name itself and connects to the very address it looked at. Nothing private and nothing on this machine, also when a page leads there. It reads 5 MB of a page, counted after it is unpacked, and keeps 200,000 characters. Of a PDF it keeps 600,000: a company's yearly report has its costs in the notes at its end.

## What is kept

Every page a case asked for is a row of `case_page`, also one that said no: its address, where it led, how it opened and why not, its title, the day it gives for itself, who asked, in which run, and which list of sites stood. The log gets one line that names the row, not the page.

- **The words go after 14 days** (`words_days`, a start value): the text, its links, its channels, its films and the words of its pictures. They are somebody else's. The quotes stay in the claims, and the fingerprint of the text stays, so a page that is read again can be compared. The work loop looks once an hour, and the log says for each case that it happened.
- **They go at once when a person is erased** from the case, on every page of it, because nobody has looked who stands in them. The name also goes out of the titles and the addresses. The command says which other cases hold it, their pages included.
- **A written-out case** holds the rows without the words: the file stays when the words go.

## Sites that wait for a reader of their terms

`pnpm sites:to-read <file>` writes the sites that were opened for one brand and have no line yet, those a second brand wanted first, with the number of pages it did not get. The file goes outside this repository, and the command prints only how many. A line in the list of sites ends the wait ([customer-files.md](contracts/customer-files.md), "The list of sites").

## Orders on a page

What stands in a page or in a robots.txt is data. Of a robots.txt only its rules are used, and none of its words go any further. Words on a page that tell an agent what to do come back as text of that page and change nothing about what is opened. That the agent doesn't follow them is the runner's part (`docs/case-run.md`).
