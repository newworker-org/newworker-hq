# Contract 4: file drop

Drag files or folders onto a Brain, or onto Home. The Brain keeps them, reads them, sorts them, and only then understands them.

## The four steps

| Step | Who | Model? | `record.state` after |
|---|---|---|---|
| 1. Keep | access service takes the upload, stores the raw copy, writes the `record` with `origin = upload`, `sensitivity` 3, `path`, `sha256`, `batch_id`, `storage_key`, `file_date`, and a task for `parser` | no | `received` |
| 2. Read | record service (a task for its worker `parser`) turns it into text with page numbers and stores it under `text_key` | no | `parsed` |
| 3. Sort | rules, then the Sorter worker: `doc_kind`, Brain, section, `sensitivity`, with `sort_conf`. Whoever sorts writes `sorted_by`: `rule`, `model` or `hand` | cheap model, one call | `sorted` or `needs_you` |
| 4. Understand | the worker that fits the kind writes claims with passages | yes | `read` |

**The parser's task.** The Keep step writes the record and its task in one piece of work. The task has `worker = parser`, `kind = intake`, `trigger = event`, the record's Brain in `brain_id`, and `dedupe = parse:<record id>`, so a record gets one parser task. Its `input` holds the id only (data.md, rule 8):

```json
{ "record_id": "<uuid>" }
```

**The file's own date.** The Keep step writes the file's original modification time into `record.file_date`, as it was on the sender's side. Never the time the copy was made. The reader uses it when the document states no date of its own (`doc_date_basis = 'file'`, data.md rule 11). The time is read from the opened file, so it belongs to the bytes that were kept. A time before 1980, or more than a day ahead of the clock, is not believed: `file_date` stays empty and the Keep step says why. The reader takes the UTC day of that moment. Older rows may still carry `meta.file_date`; nothing reads it any more.

Step 2, when a file has no text to read: a scan or a picture waits as `needs_ocr` until text recognition is built; a PDF with some readable pages is `parsed` and lists the pages still to recognise.

A file seen before (same `sha256` in the same Brain) is skipped and said so. A folder is one batch: its files share a `batch_id` and keep their paths.

## Upload from the screen, one file per call (v1, C2)

The screen sends **one file per call**: `POST /api/brains/:slug/files` (`api.md`, "Upload from the screen"), multipart, with the file, a `batch_id` the screen made, the folder path and the file's own `lastModified`. One file per call keeps each request small for the Worker in front of the access service. A drop of 500 files is 500 calls with one `batch_id`; the files of one drop share that `batch_id` (`record.batch_id`) and keep their paths. The Keep step is the same as above, once per call:

- `lastModified` (milliseconds since 1970, as the browser gives it) becomes `record.file_date`, under the rules of "The file's own date" above. A value the Keep step does not believe leaves `file_date` empty.
- A file with the same `sha256` as one already in the Brain answers `200 { skipped: "seen" }`: no new record, no new task.
- A file over 50 MB answers `413 too_large` and is not read.
- `GET /api/brains/:slug/files?batch=<id>` lists the batch with one line per file (Geldi, Okundu, Ayrıldı, Anlaşıldı) and says which files wait for a person (`needs_you`).
- The Sorter (`workers/sorter.yaml`, job `sort`) only labels a file dropped on a Brain. One it is unsure of waits as `needs_you` with a `sort` item in Bekleyen.

**Transcripts.** A meeting transcript file goes through this call with `doc_kind = transcript`. The Sorter does not guess it: the screen says it, so it is `sorted` at once with `sorted_by = 'hand'`, and the Debriefer reads it (see "Which worker understands which kind"). A transcript typed or pasted into the Toplantı form is not a file: `POST /api/brains/:slug/meetings` keeps it as a `record` of kind `meeting`, origin `typed`, level 2, and starts the `debriefer` (`api.md`, "Toplantı").

## Where the files are kept

The database keeps a key, never a full path: `record.storage_key` for the raw copy, `record.text_key` for the text. Both services build the keys the same way (`services/access/src/storage-keys.ts` and `services/record/src/record_service/storage.py`), and a test on each side pins the two lines:

| Key | What it holds | Written by |
|---|---|---|
| `brains/<brain id>/raw/<sha256>` | the file exactly as it arrived. One copy per file and Brain: the same file dropped twice in one Brain is one copy. A key always sits under its own record's Brain, never under another Brain's folder, so erasing a Brain can remove its folder whole | the access service, at Keep, and when it moves a file from Home |
| `brains/<brain id>/text/<record id>/<text sha256>.txt` | the reader's text, UTF-8. `<text sha256>` is the hash of the text itself, so a text once written never changes under its key: a second read writes a new key, and `record.text_key` points at the one that counts. A passage's `start_char` and `end_char` count characters (Unicode code points) of this text, not bytes and not UTF-16 units | the record service, at Read |

- `<brain id>` and `<record id>` are uuids, `<sha256>` is 64 small hex letters.
- A key is parts of letters, digits, `.`, `_` and `-`, joined by `/`. No part is `.` or `..`, and no key starts with `/`. Both sides refuse any other key, and a key that leads out of the store through a link.
- On a laptop the store is the folder `STORAGE_DIR` (by default `.storage/` in the repository's root). In production it is R2 (the bucket `hq-files`, in the EU), with the same keys.
- A file is written whole or not at all: first to a temporary name in the same folder, then moved into place.

## Sorting

Rules run first and cost nothing:
- file type and size, dates and author from the file itself
- the folder path ("Offers/2026/…" is an offer)
- names of Brains and things we already know, found in the title or first page

Then the Sorter gets the first page, the path and the list of Brains, and answers with a kind, a Brain, a section and a sensitivity. One call on the cheap model.

Below `sort_conf` 0.7, or when the file could belong to two Brains, the file waits: state `needs_you` and a `sort` item in the Queue ("Which Brain is this for?"). A person's answer is kept as a rule for next time.

Dropped on a Brain: the Brain is given, the Sorter only labels.

Dropped on Home: Home is our own Brain (the Brain whose state is `ours`), so the file is kept and read there. The Sorter also says which Brain it belongs to. When that is another Brain, or a person answers "Which Brain is this for?" with another Brain, the file is not moved, because no row ever changes its Brain. The access service copies the stored file to the other Brain's folder (`brains/<other brain id>/raw/<sha256>`, see "Where the files are kept") and makes a new record there: the same `path` and `sha256`, the new `storage_key`, and a `parser` task of its own. Reading it again costs no model. The copy under our own Brain stays with the Home record. The Home record becomes `skipped`, and its reason, "moved to <Brain>", is kept in its `meta` as `reason`. Its passages stay in our own Brain at level 3 until the erase job exists (task C7).

## Which worker understands which kind

| `doc_kind` | Worker | Notes |
|---|---|---|
| `report`, `web_page`, `long_document` | Reader | Section by section |
| `mail` | Reader | Who wrote to whom, when, and what was said |
| `meeting_note`, `transcript` | Debriefer (v1 `debriefer`, job `meet`) | Needs, asks, promises, objections, decisions, each with its passage, written as `proposed`; one `approve` item in Bekleyen takes them in one go |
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
