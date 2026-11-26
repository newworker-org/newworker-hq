# Contract 4: file drop

Drag files or folders onto a Brain, or onto Home. The Brain keeps them, reads them, sorts them, and only then understands them.

## The four steps

| Step | Who | Model? | `record.state` after |
|---|---|---|---|
| 1. Keep | access service takes the upload, stores the raw copy, writes the `record` with `origin = upload`, `path`, `sha256`, `batch_id` | no | `received` |
| 2. Read | record service turns it into text with page numbers and stores it under `text_key` | no | `parsed` |
| 3. Sort | rules, then the Sorter worker: `doc_kind`, Brain, section, `sensitivity`, with `sort_conf` | cheap model, one call | `sorted` or `needs_you` |
| 4. Understand | the worker that fits the kind writes claims with passages | yes | `read` |

A file seen before (same `sha256` in the same Brain) is skipped and said so. A folder is one batch: its files share a `batch_id` and keep their paths.

## Sorting

Rules run first and cost nothing:
- file type and size, dates and author from the file itself
- the folder path ("Offers/2026/…" is an offer)
- names of Brains and things we already know, found in the title or first page

Then the Sorter gets the first page, the path and the list of Brains, and answers with a kind, a Brain, a section and a sensitivity. One call on the cheap model.

Below `sort_conf` 0.7, or when the file could belong to two Brains, the file waits: state `needs_you` and a `sort` item in the Queue ("Which Brain is this for?"). A person's answer is kept as a rule for next time.

Dropped on a Brain: the Brain is given, the Sorter only labels. Dropped on Home: the Sorter also picks the Brain.

## Which worker understands which kind

| `doc_kind` | Worker | Notes |
|---|---|---|
| report, web page, long document | Reader | Section by section |
| meeting_note, transcript | Debriefer | Needs, asks, promises, objections, decisions |
| offer, invoice, contract | Reader with a fixed template | Amounts, dates, parties |
| cv | Reader, roles only | Personal data: `sensitivity` 3, never on a share link |
| sheet | Reader on a summary of the sheet | Tables stay in the record |
| other, or unreadable | nobody | Kept and listed, `skipped` with the reason |

## Limits for the start

- 50 MB per file, 500 files per drop.
- Text, PDF, Word, PowerPoint, Excel, CSV, Markdown, HTML, images with text.
- Scans go through text recognition. Audio and video are out of scope.
- A dropped file is `sensitivity` 2 until sorted. Level 3 and 4 never leave the Brain and never appear on a share link.

## On screen

A drop shows one line per file moving through Kept, Read, Sorted, Understood, in the Live place. Each file becomes a source dot. Its claims travel out of it as they are written.
