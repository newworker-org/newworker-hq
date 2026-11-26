# Contract 4: file drop

Drag files or folders onto a Brain, or onto Home. The Brain keeps them, reads them, sorts them, and only then understands them.

## The four steps

| Step | Who | Model? | `record.state` after |
|---|---|---|---|
| 1. Keep | access service takes the upload, stores the raw copy, writes the `record` with `origin = upload`, `sensitivity` 3, `path`, `sha256`, `batch_id` | no | `received` |
| 2. Read | record service (a task for its worker `parser`) turns it into text with page numbers and stores it under `text_key` | no | `parsed` |
| 3. Sort | rules, then the Sorter worker: `doc_kind`, Brain, section, `sensitivity`, with `sort_conf`. Whoever sorts writes `sorted_by`: `rule`, `model` or `hand` | cheap model, one call | `sorted` or `needs_you` |
| 4. Understand | the worker that fits the kind writes claims with passages | yes | `read` |

Step 2, when a file has no text to read: a scan or a picture waits as `needs_ocr` until text recognition is built; a PDF with some readable pages is `parsed` and lists the pages still to recognise.

A file seen before (same `sha256` in the same Brain) is skipped and said so. A folder is one batch: its files share a `batch_id` and keep their paths.

## Sorting

Rules run first and cost nothing:
- file type and size, dates and author from the file itself
- the folder path ("Offers/2026/…" is an offer)
- names of Brains and things we already know, found in the title or first page

Then the Sorter gets the first page, the path and the list of Brains, and answers with a kind, a Brain, a section and a sensitivity. One call on the cheap model.

Below `sort_conf` 0.7, or when the file could belong to two Brains, the file waits: state `needs_you` and a `sort` item in the Queue ("Which Brain is this for?"). A person's answer is kept as a rule for next time.

Dropped on a Brain: the Brain is given, the Sorter only labels.

Dropped on Home: Home is our own Brain (the Brain whose state is `ours`), so the file is kept and read there. The Sorter also says which Brain it belongs to. When that is another Brain, or a person answers "Which Brain is this for?" with another Brain, the file is not moved, because no row ever changes its Brain. The access service makes a new record in the other Brain from the same stored file: the same `path` and `sha256`, and a `parser` task of its own. Reading it again costs no model. The Home record becomes `skipped`, and its reason, "moved to <Brain>", is kept in its `meta` as `reason`. Its passages stay in our own Brain at level 3 until the erase job exists (task E1).

## Which worker understands which kind

| `doc_kind` | Worker | Notes |
|---|---|---|
| `report`, `web_page`, `long_document` | Reader | Section by section |
| `mail` | Reader | Who wrote to whom, when, and what was said |
| `meeting_note`, `transcript` | Debriefer | Needs, asks, promises, objections, decisions |
| `offer`, `invoice`, `contract` | Reader with a fixed template | Amounts, dates, parties |
| `cv` | Reader, roles only | Personal data: `sensitivity` 3, never on a share link |
| `sheet` | Reader on a summary of the sheet | Tables stay in the record |
| `structured` | nobody | A sheet in our format. Its rows are loaded as they are, see "Without a document" |
| `other`, or unreadable | nobody | Kept and listed, `skipped` with the reason |

## Without a document

Not every dot has a document behind it. Knowledge we simply have comes in two ways, and neither uses a model.

**Typed by hand.** The Add form in a Brain: kind (decision, need, promise, fact, relation and the rest), what it is about, a short line, the full sentence, a date, who said it. It becomes a claim with `origin = hand`. Its proof is the person and the day: "said by Muhammed, 26 Nov".

**A sheet in our format.** One row per claim, dropped on a Brain like any file. The Sorter sees the header and loads it as it is, with `origin = import`. Columns: `kind, about, short, body, section, date, said_by, relation, to`. Bad rows are listed, good rows load. The rows wait as `proposed` until a person approves them in one go in the Queue.

A meeting is the middle case: the notes are kept as a record of kind `note`, so every claim from them still points at a sentence.

The Report page is the way back out: it writes a readable document from a Brain's claims.

## Two tiers

Every dropped file is kept, read and made searchable. That is tier 1 and costs no model beyond the Sorter's one call. Tier 2, turning a file into claims, runs by itself only inside the drop's budget (set in Rules). Above it the drop waits with a `spend` item in the Queue that states the price.

## Limits for the start

- 50 MB per file, 500 files per drop.
- Text, PDF, Word, PowerPoint, Excel, CSV, Markdown, HTML, images with text.
- Scans and pictures wait as `needs_ocr` until text recognition is built. Audio and video are out of scope.
- A file that came from outside is `sensitivity` 3 or more until it is sorted. That covers a dropped file (`origin = upload`), a loaded sheet (`import`) and, once it is built, a file a guest sends through a share link (`share_link`). Today a share link only reads: see `data.md`, "What a share link reads". "Sorted" means `sorted_by` is filled in. The database refuses a lower level before that, whatever state the file is in. There is no default level. Level 3 and 4 never leave the Brain and never appear on a share link.

## On screen

A drop shows one line per file moving through Kept, Read, Sorted, Understood, in the Live place. Each file becomes a source dot. Its claims travel out of it as they are written.
