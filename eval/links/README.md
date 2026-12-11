# The link measure (task T8-1)

Measures the link step (`workers/linker.yaml`, page 8 of the plan) on two answer keys before it is wired into the
loop. Nothing is written to any Brain: every call goes through the money wrapper inside one dry-run task of our own
Brain, and the replies are only counted.

## The two keys

| Set | What it is | Links |
|---|---|---|
| `maker` | `pnpm maker make --shape uretici --seed 1 --out <folder>`: the truth rows that tie two things (a unit's manager, what a site offers, where a product is made), kept when one sentence of the file names both | 81 (31 manages, 43 offers, 7 made at) |
| `hand` | two hand readers' lists of a real company's files: the pairs both took | 171 on his four files |

The `hand` files and lists are real papers. They stay in the project files and are read at run time; they are never
copied into this repository.

## The halves

Tuning looks only at the tuning half; the report is on the held half.

- `maker`: odd file numbers tune (34 links), even ones are held (47).
- `hand`: odd pages tune, even pages are held; a one-page text is cut at its `#` headings instead. A key link sits in
  the block that holds its quote (93 tune, 78 held, 0 placed by a guess).

Only the half's own text is sent, so the held half is never read while tuning.

## Commands

```sh
# the text of a real file as the engine reads it (outside the repository)
uv run --project services/record python eval/links/pages.py <file> <name> <out-folder>/<name>.txt

pnpm links:measure --set maker --maker <maker folder> --check piece --half held
pnpm links:measure --set hand --text <text folder> --hand <folder with readerA.json, readerB.json> \
  --own newworker --check piece --pieces passages --half held
```

`--pieces passages` sends the reader's own passages, each under its heading path, as the Reader is given them; it
needs the `.passages.json` that `pages.py` writes beside the text.

It prints `found X of Y`, how many written links match a key link (or, for `hand`, any link either reader took),
how many are left to mark by hand, what the code check refused, and the cost. `--out` keeps every reply;
`--again <file>` checks and scores kept replies again with no call. `--job` and `--budget` let a larger model be tried
for this step without changing the card's job.
