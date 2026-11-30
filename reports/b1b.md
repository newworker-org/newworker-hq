# B1b report: look-alikes of our files, and questions typed the way people type

Branch `t/b1b-lookalikes` (from origin/main 746182e). Nothing in this report is real company text: counts only.

## What was built
- `services/access/src/lookalike/`: `names.ts` (the name list: schema, pieces for a long file, drop names not in the text), `scan.ts` (what is a date, a year, a number, a code, a link, a list or section number), `swap.ts` (one look-alike from a seed), `turkish.ts` (endings after a changed name by vowel harmony), `pools.ts` (made-up "Örnek" names), `check.ts` (the check by code), `source.ts` (file to text: Markdown, YAML and text as they are, HTML to Markdown, PDF by `pdftotext`), `run.ts` (the runner, can be picked up again).
- `pnpm engine:lookalike run --brain <slug> --sources <folder> --out <folder> [--files A26,B09] [--names-only] [--per-file 14] [--seed n]`. The output folder must be outside the repository.
- `engine:measure typed --questions <file> [--only folded,caps,short] [--brain <slug>]`: folded and caps by code (no key, no database), short by the small model. Files `<stem>.folded.yaml`, `.caps.yaml`, `.short.yaml` beside the source, same guard as Q1 (`exam` or `eval`, outside the repository, mode 0600, flag `wx`: never over a file).
- Model door: the measurer card got two more kinds of request (`NAMES:` and `SHORT:`), both under the existing job `read`. No new job name, no contract change, no model name in code.
- `config/runs.yaml`: two named caps, `b1b-lookalikes` 2 and `b1b-short` 0.5 (a config file, not a contract).

## Calls of my own (call)
- Method as recommended: the small model lists names once per file (in pieces of 30,000 characters); code does the rest from seeded pools.
- Names: the model puts the fullest form as `name` and shorter forms as `aliases`. A company's full form becomes "Örnek <word> A.Ş.", its short forms "Örnek <word>". People "Örnek <Surname>", projects "... Projesi", deals "... Anlaşması". Every entity gets another word in every look-alike of the file (checked). Technology names, laws, countries, big cities and months are not listed; third-party companies are.
- Links and e-mail addresses that hold a listed name get a made-up slug (`ornek-...`). Other numbers inside links stay.
- Dates: every date and year moves by the same whole years (at least the span of the file plus 2), so no original year is used again, order and lengths of time stay, and a date stays valid. Day and month without a year move by a few days.
- Numbers: every number with two digits or more, a decimal, a % or money sign, or a unit word after it is changed to another number of about the same size, written the same way, and never one the original holds. The same number written twice becomes the same new number. A lone digit in plain text stays. List numbers at a line start and section numbers like 3.1 (and the places that point at them) stay and are not counted.
- Sums are not kept equal to their parts: each number is changed on its own.
- Digits of codes (SM-2024-001, KVKK6698, 007) are replaced by digits of the same count.
- Turkish endings: apostrophe endings are written again for the new name (plural, "his", genitive, dative, locative, ablative, accusative, "with"). An English `'s` stays. An ending that is not understood, or letters stuck to a name with no apostrophe, are left and counted.
- A file with no names found gets no look-alikes (they would keep the names).
- Short question names: capitalised words (not an opening question word) and acronyms of the source question; the short question must hold one of them by its first five letters. It may not hold a number of two digits or more that the source question does not hold.

## Checks by code
Per look-alike, on the finished text, with the same scanner as the swap: no original name (folded, also inside links), no original number, code, year or date, no entity with the name another look-alike of the file gave it, not the original text. A refused one is tried again with another seed (6 tries), counted by kind. Each rule was removed once to see its test fail (name, number, code, date, repeated names, name in a link; short: drops names, adds value, word count; fold of â): every one failed as it should.

## Tests
`test/lookalike.test.ts` (20) and `test/typed.test.ts` (11), made-up "Örnek" data and a temporary `eval` folder; no question file of ours was opened.

## Conditions of the control thread
1. Every look-alike starts with `# Örnek <company> A.Ş. iç belgesi` (its own made-up company, another in every look-alike of the file, never one of the file's other names), and carries that company in its file name: `<n>-ornek-<company>-<kind>.md`. The checks read the text with that line in it. Our 70 originals are untouched.
2. The manifest (`testbrain/lookalikes/manifest.jsonl`, one line per look-alike) holds: `tag` ("look-alike"), `kind` of document, `original` (record title) and `original_sha256` (the record's hash in run 4's Brain), `lookalike` (path), `load_name` (file name), `owner`, `seed`, counts of what was replaced.
3. `--tags <file>` on `engine:measure found` and `used`. The file (outside the repository, refused inside it) is a list of {id, kind} (or `{records: [...]}`, or an object id to kind), kinds original, look-alike, legislation. `found` writes per question `sent_kinds` (passages sent by kind) and in the summary `passages_sent_by_kind` and `questions_with_a_look_alike_sent`. `used` writes per answer `cited_kinds` and in the summary `answers_citing_a_look_alike` and `cited_records_by_kind`. Counts only. The exam's own run summary (`engine:exam`) was not changed (call: it does not read the passages sent; the measure's `used` is the run that does). Tests in `test/tags.test.ts` with a made-up list.

## Money and counts
- Names step (model, job `read`), 69 files, cap $0.35: spent **$0.1265665**. Build of the look-alikes by code: free.
- Cost measure beforehand: 2 files $0.0016 (12,071 characters); 2 made-up questions $0.00064.
- Look-alikes made: 965 of 966 asked (69 files x 14). One was given up after 6 tries (a file whose names the swap could not remove from one place: the check refused it every time, as it should). Names replaced and numbers replaced are in the progress file and the run log; the check refused a look-alike before writing in some tries (name_reused 24 plus 35, number_reused 802, date_reused 4 across the two launches), never one was written.
- First launch found a bug: a code such as SP-02 became SP-27, which reads as the number 27 that the file already holds; 110 look-alikes were refused for it. Fixed (a code may not take a number of the file; a test fails without the fix) and the missing ones were made in a second launch with no model call.
- By kind of document (look-alikes): see the end of this file.
- Short questions (run later, see the end of this file): the line below was true before that run.
- (old) Short questions: **not run yet.** The command needs the path of the question file (it is under a guarded `eval` or `exam` folder and I may not look for it). Command: `pnpm engine:run start b1b-short` then `pnpm engine:measure typed --questions <file> --brain <slug>`. Forecast $0.09, up to $0.15 (cap $0.15). Folded and caps need no money.

## What I did not do
- The short questions were not run (see above).
- Sources (coordinator's ruling): the text of all 70 files is taken from run 4's Brain (`hq_proof4`): its passages joined in order, read with a read-only query. Names, hashes and the kind of document come from the record rows (the kind is my own rule from the title, in a sidecar file). Nothing was fetched again. (An earlier trial fetched the web pages: dropped, not used.) The records hold no `doc_kind`, so the kinds are my own: web company page 11, web project page 11, web practice-area page 3, web third-party listing 2, plan/decisions/review notes 9, technical specification 6, brief and commercial notes 5, register YAML 4, presentation and design 4, contract page (data and intake) 3, policy or notice PDF 3, proposal 3, research note 3, technical book 2, price list and offer book 1. We hold no legal contract between two parties; the three "contract" pages are our own data and intake contracts.
- One record (Almanac Onboarding) holds 50 characters of text; it gets no look-alike, so 69 files are covered.
- No model-run test of the database path of the measurer's new kinds (the real path was run by hand on 2 files and 2 questions in a private database, `hq_b1b`).
- Written-out numbers ("fifty") and sums are not touched.

## Look-alikes by kind of document (965)
- web: company site page: 154
- web: project page: 154
- plan, decisions and review notes: 126
- technical specification: 83
- brief and commercial notes: 70
- register (YAML): 56
- contract page (data and intake): 42
- policy or notice (PDF): 42
- presentation and design: 42
- proposal: 42
- web: practice-area page: 42
- research note: 42
- web: third-party listing: 28
- technical book: 28
- price list and offer book: 14

The kinds are my own rule from the record title (the records hold no kind). We hold no legal contract between two parties; the "contract page" kind is our own data and intake contracts.

## Typed questions run (Q1 file of 272 questions)
- folded: 272 written; caps: 272 written; short: 239 of 272 made. Skipped by code: drops_names 27, word_count 6, adds_value 0, no_reply 0, not_run 0.
- Short spend: **$0.0551597** of the $0.15 cap. Folded and caps cost nothing.
- Files sit beside the source in its guarded folder (`<stem>.folded.yaml`, `.caps.yaml`, `.short.yaml`). The code asks for mode 0600; the network mount shows 644 for every file there (the mount does not keep modes). I did not open any of them.
