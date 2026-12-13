# The Brain line (task S2.2): count a set that has been read

`pnpm measure brain` counts the numbers of the Brain line on a local database that has already read a set. It prints
each number beside its pass mark and writes one result row. It reads no file into the Brain and calls no model.

**Counting is free. Reading a set costs money** (the reader, the checker, the sorter and the link step call a model),
and it needs the lead's go. Do not run the reading steps below without it.

## What it counts

| Line | What | Set | Mark (`config/brain-line.yaml`) |
|---|---|---|---|
| 1 | Bad subgroups: a file title, a document kind, our company under another name, an empty word | M1, M2 | 0 |
| 2 | Cut names, and the Brain's own company as balls | M1, M2 (H: the ball only) | 0 cut, 1 ball |
| 3 | Links found with both ends right; written links that are wrong | M2 | found at least 90%, wrong at most 5% |
| 4 | Links of the 171 found; written links that are wrong | H | found at least 50%, wrong at most 1 in 5 |
| 5 | Two-firm pairs merged without a person | M1, M2 | 0 |
| 6 | Exam answers right (read from the latest `pnpm measure run` row of the set) | M2 | at least 40 of 60 |
| 7 | Real things found, of the truth list | M1, M2 | none yet: set after the baseline |
| 9 | Our Brain's exam | A | none yet; set A has no counting until the files and questions come |

Each line prints PASS, FAIL or "no mark". "Wrong" links need a person: a written link that matches no key is only
unknown. With no marks file, the command says a line "waits for a person's marks" unless even every unknown link
being wrong would still pass.

## The keys stay outside the repository

The maker's `key.json`, the hand readers' lists and the text of his files hold real or invented company text. The
command refuses a `--key`, `--text`, `--marks` or `--unknown-out` path inside this repository. It prints numbers and
fixed words only: never a name, a quote or a line of a key or a Brain.

## Read a set on a local database

Local database and the code, as in the README at the root. Never production.

```sh
pnpm db:start
pnpm db:reset                    # an empty database, migrated, seeded, with the accounts
pnpm workers:sync                # the worker cards
# The maker's company is the Brain's own company: give the Brain its name.
M=/tmp/brain-line-m2             # any folder outside the repository
pnpm maker make --shape uretici --seed 2 --out $M/files
mv $M/files/key.json $M/key.json # the key must NOT be kept as a file of the Brain
pnpm file:keep newworker $M/files
pnpm record:run                  # leave it running until the files are read into text; stop it with Ctrl-C at the end
pnpm work:run --until-idle       # Reader, Checker, Sorter, Matcher. Run it again if it ends while record:run still reads
```

The link step is on only for a Brain named in `config/links.yaml`. Lines 3 and 4 count the links the link step wrote,
so they read as 0 found while it is off.

These steps (`record:run`, `work:run`) call the model and cost money. They are not part of this command. The reading
run reports its own cost.

## Count it

```sh
# Maker set. --text is the folder of the maker's files, which the key's sentences are looked up in (line 3, M2 only).
pnpm measure brain --brain newworker --set M2 --key $M/key.json --text $M/files --by you@example.com

# Hand set. --key is the folder with readerA.json and readerB.json, --text one .txt for each of his files
# (pages.py output, as for `pnpm links:measure --set hand`).
pnpm measure brain --brain newworker --set H --key <hand folder> --text <text folder> --by you@example.com
```

Options:

- `--marks <file>`: a JSON list of link ids a person marked wrong.
- `--unknown-out <file>`: writes the unknown links (id, file, both names, relation, quote) to a file for the person
  to mark. It holds names, so it stays outside the repository. Nothing of it is printed.
- `--how hand|change|schedule`, `--change <ref>`: as in `pnpm measure run`. A run by hand needs `--by`.
- `--compare <result id>`: names an earlier row of the same set. The keep rule weighs marks for each question; a
  counting row has none, so it prints "Keep rule: needs answers" and leaves the verdict empty.

One row is written to `measure_result`: kind `maker` (M1, M2) or `reading` (H), the counts as numbers, the code and
config versions, cost 0.

## The code

- `maker-count.ts`: lines 1, 2, 5 and 7, and the maker set's link score (line 3).
- `hand-count.ts`: line 4.
- Both take a key path and a `LineSource` (`source.ts`), which the access service fills from its data module
  (`services/access/src/data/brain-line.ts`), and return counts only.
- `count.test.ts` tests them on tiny made-up keys. The database test is
  `services/access/test/db/measure-brain.test.ts`.
