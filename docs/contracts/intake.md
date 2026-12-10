# Contract 4: file drop

Drag files or folders onto a Brain, or onto Home. The Brain keeps them, reads them, sorts them, and only then understands them.

## The four steps

| Step | Who | Model? | `record.state` after |
|---|---|---|---|
| 1. Keep | access service takes the upload, stores the raw copy, writes the `record` with `origin = upload`, `sensitivity` 3, `path`, `sha256`, `batch_id`, `storage_key`, `file_date`, and a task for `parser` | no | `received` |
| 2. Read | record service (a task for its worker `parser`) turns it into text with page numbers and stores it under `text_key` | no | `parsed` |
| 3. Sort | rules, then the Sorter worker: `doc_kind`, Brain, section, `sensitivity`, with `sort_conf`. Whoever sorts writes `sorted_by`: `rule`, `model` or `hand`. The Sorter's model call on a file is not built yet (contract PR 3). Since B3 the `sorter` card sorts facts after the Checker (`worker.md`). Until its file job is built, a file is labelled by the rules, or waits for a person with a `sort` item | cheap model, one call | `sorted` or `needs_you` |
| 4. Understand | the worker that fits the kind writes claims with passages | yes | `read` |

**The parser's task.** The Keep step writes the record and its task in one piece of work. The task has `worker = parser`, `kind = intake`, `trigger = event`, the record's Brain in `brain_id`, and `dedupe = parse:<record id>`, so a record gets one parser task. Its `input` holds the id only (data.md, rule 8):

```json
{ "record_id": "<uuid>" }
```

**The file's own date.** The Keep step writes the file's original modification time into `record.file_date`, as it was on the sender's side. Never the time the copy was made. The reader uses it when the document states no date of its own (`doc_date_basis = 'file'`, data.md rule 11). The time is read from the opened file, so it belongs to the bytes that were kept. A time before 1980, or more than a day ahead of the clock, is not believed: `file_date` stays empty and the Keep step says why. The reader takes the UTC day of that moment. Older rows may still carry `meta.file_date`; nothing reads it any more.

Step 2, when a file has no text to read: a scan or a picture waits as `needs_ocr` until text recognition is built; a PDF with some readable pages is `parsed` and lists the pages still to recognise.

A file seen before (same `sha256` in the same Brain) is skipped and said so. A folder is one batch: its files share a `batch_id` and keep their paths.

## Upload from the screen, one file per call (v1, C2)

The screen sends **one file per call**: `POST /api/brains/:slug/files` (`api.md`, "Upload from the screen"), multipart, with the file, a `batch_id` the screen made, the folder path and the file's own `lastModified`. One file per call keeps each request small for the Worker in front of the access service. A drop has no limit on its files: they are queued on the screen and sent in the background, with one `batch_id`; the files of one drop share that `batch_id` (`record.batch_id`) and keep their paths. A file over 50 MiB does not go in this call: it goes in parts (below). Nothing is ever held whole in memory: a file streams through the Worker into R2, a part at a time. The Keep step is the same as above, once per call:

- `lastModified` (milliseconds since 1970, as the browser gives it) becomes `record.file_date`, under the rules of "The file's own date" above. A value the Keep step does not believe leaves `file_date` empty.
- A file with the same `sha256` as one already in the Brain answers `200 { skipped: "seen" }`: no new record, no new task.
- A file over 50 MiB answers `413 too_large` here and is not read: the screen sends it in parts. A path or a name on the never-load list answers `400 never_load` (contract PR 2; before it was `400 bad_request`).
- `GET /api/brains/:slug/files?batch=<id>` lists the batch with one line per file (Geldi, Okundu, Ayrıldı, Anlaşıldı) and says which files wait for a person (`needs_you`).
- The Sorter (`workers/sorter.yaml`, job `sort`) only labels a file dropped on a Brain. One it is unsure of waits as `needs_you` with a `sort` item in Bekleyen.

**Transcripts.** A meeting transcript file goes through this call with `doc_kind = transcript`. The Sorter does not guess it: the screen says it, so it is `sorted` at once with `sorted_by = 'hand'`, and the Debriefer reads it (see "Which worker understands which kind"). A transcript typed or pasted into the Toplantı form is not a file: `POST /api/brains/:slug/meetings` keeps it as a `record` of kind `meeting`, origin `typed`, level 2, and starts the `debriefer` (`api.md`, "Toplantı").

## Where the files are kept

The database keeps a key, never a full path: `record.storage_key` for the raw copy, `record.text_key` for the text. Both services build the keys the same way (`services/access/src/storage-keys.ts` and `services/record/src/record_service/storage.py`), and a test on each side pins the two lines:

| Key | What it holds | Written by |
|---|---|---|
| `brains/<brain id>/raw/<sha256>` | the file exactly as it arrived. One copy per file and Brain: the same file dropped twice in one Brain is one copy. A key always sits under its own record's Brain, never under another Brain's folder, so erasing a Brain can remove its folder whole | the access service, at Keep, and when it moves a file from Home |
| `brains/<brain id>/up/<upload id>` | a file sent in parts, exactly as it arrived (contract PR 2). Not `raw/<sha256>`: the hash the screen sends is not trusted to name a stored file. `record.storage_key` names it. **The record keeps its `sha256` empty until the record service has checked it.** The hash the browser sent stays on the `upload` row as a claim, and the access service also writes it to `record.meta.sha256_claim` at `finish` (contract PR 3; `data.md`, "Keys in `record.meta`"); the record service reads the claim from that key, and from the R2 metadata only when the key is missing. It is never written to `record.sha256`. The record service computes the SHA-256 while it streams the file to read it. When it equals the claim, it writes `record.sha256`. When it differs, the record fails with the reason `hash_mismatch` and `sha256` stays empty. When the computed hash is already the `sha256` of another record of the Brain (`record_brain_id_sha256_key` is unique), the record ends `skipped` with the reason `duplicate` and `meta.duplicate_of` the record id of the one already kept, and its `sha256` stays empty, so the unique key is never the thing that answers. So `POST files/seen`, `POST uploads` and `finish` read only hashes the server computed, and the claim of a browser never keeps the true file out. The key builders of both services learn this form in task F1, with the test that pins them | the access service, at the end of a parts upload |
| `brains/<brain id>/text/<record id>/<text sha256>.txt` | the reader's text, UTF-8. `<text sha256>` is the hash of the text itself, so a text once written never changes under its key: a second read writes a new key, and `record.text_key` points at the one that counts. A passage's `start_char` and `end_char` count characters (Unicode code points) of this text, not bytes and not UTF-16 units | the record service, at Read |

- `<brain id>` and `<record id>` are uuids, `<sha256>` is 64 small hex letters.
- A key is parts of letters, digits, `.`, `_` and `-`, joined by `/`. No part is `.` or `..`, and no key starts with `/`. Both sides refuse any other key, and a key that leads out of the store through a link.
- On a laptop the store is the folder `STORAGE_DIR` (by default `.storage/` in the repository's root). In production it is R2 (the bucket `hq-files`, in the EU), with the same keys.
- A file is written whole or not at all: first to a temporary name in the same folder, then moved into place.

## Big files: a drop, and a file sent in parts (contract PR 2, F1)

A drop is a row of its own, `batch` (`data.md`), made by the screen before its first file. Every file of a drop has one `upload` row, whatever happens to it: kept, already in the Brain (`seen`), refused (with a reason), aborted or failed. A file up to 50 MiB may still go in one call (`POST files`). A larger file, up to 2 GiB (`MAX_FILE_BYTES`; the screen says 2 GB), goes in parts:

1. `POST uploads` starts it: the access service starts an R2 multipart upload and keeps the `upload` row (`how = parts`).
2. `PUT uploads/:id/parts/:n` sends the parts, up to four at once (`UPLOAD_PARTS_AT_ONCE`). Every part but the last is exactly 8 MiB (`UPLOAD_PART_BYTES`: R2 needs at least 5 MiB and one size for every part but the last). Each part streams through the Worker into R2; its `etag` is kept in `upload_part`, because R2's Worker binding cannot list the parts of an upload. A part sent again replaces the first.
3. `POST uploads/:id/finish` completes the R2 upload with the kept etags, keeps the record (`storage_key` is `brains/<brain id>/up/<upload id>`) and queues the parser task as in "Upload from the screen".
4. A lost connection is resumed with `GET uploads/:id`, whose `done` lists the parts kept. An upload still `sending` after 7 days (`UPLOAD_ABORT_DAYS`) is aborted by the access service, as R2 drops its parts then.

The screen asks `POST files/seen` with the hashes of a whole drop first, so a file the Brain already has is not sent at all ("zaten Beyinde").

## A long document, read in page ranges (contract PR 2, F2)

The first `parser` task opens the file. Above `PAGE_RANGE_PAGES` (50) pages it writes one `record_part` row for each 50 pages and one task for each, and reads none itself. Up to three readers take the parts side by side. Each part writes its text under its own key and its passages with `part` set and their offsets into the part's text. The part that finishes last (it takes the record's row `for update` and finds every part at rest) joins the parts' texts in page order into the record's one text under the usual key, moves each part's passages by that part's start (one statement for each part), sets the record `parsed` and starts the Reader once, with the first parser task as the follow-up's parent (the unique index makes it once). After the join every offset points into the record's one text, as for any record, so the Reader, the sheets and Ask change nothing. **A part that cannot be read** (`needs_ocr`, `failed`) leaves the other parts as they are. **A part task that dies:** a part task that ends `failed` (its tries are spent, or its lease lapsed until they were) sets its part `failed`, with the reason (`timeout` when it only ran out of tries, else the code it knows), in the same write that fails the task, and then looks for the last part at rest like any part does. So the last part to rest always joins, the record never stays `received`, and the batch settles; `probe p457` holds it. The record then follows the rule just below, and `meta.reason` is set, which puts it in the `problems` filter of `GET files` (a gap in its text is never silent). A part is at rest when it is `parsed`, `needs_ocr` or `failed`. The part that finishes last finds every part at rest and joins the `parsed` parts, in page order, into the record's text. Then the record is: `needs_ocr` if any part is `needs_ocr`; else `failed` if no part is `parsed`; else `parsed`, with the pages of a failed part missing from its text. In every case with a failed or `needs_ocr` part, `meta.reason` holds the first failing part's code (in part order), and the Reader starts only when the record is `parsed`. A page-range task is the one task the record service may queue for itself under `parser`: its parent is the first parser task of the file, never a part, so the chain cannot grow, and a part has one task (`data.md`, "Who writes what").

**Where a passage stands.** A passage keeps the page it starts on (`page`, from 1), the last page when it runs onto later ones (`page_last`) and where it starts in its page's text (`page_char`). A citation opens the file on `page` and finds the quote there.

**Personal data (F3).** When it cuts passages, the record service marks the spans it finds (`tc_kimlik`, `iban`, `phone`, `email`, `plate` and, since contract PR 3, `card`: 13 to 19 digits, whole or in groups split by one space or dash, that pass the Luhn check) in `passage.pii`, with offsets into the passage's `body`. A passage with a span is level 3 or more, so a person below level 3 never gets it, and a share link and a room edition never do. A person at level 3 or more sees it whole, with its spans marked: the sheets send `pii` with the text (contract PR 3). A screen line about personal data says who may see it ("yalnızca 3. düzey ve üstü görür"), never that it is hidden. The count of passages with spans in a drop is the `pii` count of its batch.

## Sorting

Rules run first and cost nothing:
- file type and size, dates and author from the file itself
- the folder path ("Offers/2026/…" is an offer)
- names of Brains and things we already know, found in the title or first page

Then the Sorter gets the first page, the path and the list of Brains, and answers with a kind, a Brain, a section and a sensitivity. One call on the cheap model. That call on a file is not built yet (contract PR 3): until it is, a file is labelled by the rules, or waits for a person with a `sort` item. Since B3 the `sorter` card sorts facts after the Checker (`worker.md`). Until the file job runs before the Reader, the Sorter decides a dropped file's level at the start of its run after the Checker (SL1a, contract PR 4). Rules first: a CV, a people word in the name or path, or many passages with personal data keep it at 3. Then one call: the model may set 2, 3 or 4 when it is at least 0.7 sure, never 1. Unsure, it stays 3 and unsorted. A level a person set (`POST files/:id/level`, `sorted_by = 'hand'`) is never changed by the model: the model's write is `where sorted_by is distinct from 'hand'`, so a person's level set meanwhile stays. The level step makes no `sort` item.

For the Brain (not the level): below `sort_conf` 0.7, or when the file could belong to two Brains, the file waits: state `needs_you` and a `sort` item in the Queue ("Which Brain is this for?"). A person's answer is kept as a rule for next time.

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

A Brain may switch on `hold_level3` (contract PR 3; `events.md`, "Personal data and the model"): then no file text of level 3 or more goes to a model, so a held file stays in tier 1.

Every dropped file is kept, read and made searchable. That is tier 1 and costs no model beyond the Sorter's one call. Tier 2, turning a file into claims, runs by itself only inside the drop's budget (set in Rules). Above it the drop waits with a `spend` item in the Queue that states the price.

## Limits for the start

- 50 MiB per file in one call, 2 GiB in parts (`MAX_UPLOAD_BYTES`, `MAX_FILE_BYTES`). No limit on the files of a drop. Storage: 50 GB a Brain (`STORAGE_ALLOWANCE_BYTES`), a warning from 80%, new files refused when full (`409 storage_full`).
- Text, PDF, Word, PowerPoint, Excel, CSV, Markdown, HTML, images with text.
- Scans and pictures wait as `needs_ocr` until text recognition is built. Audio and video are out of scope.
- A file that came from outside is `sensitivity` 3 or more until it is sorted. That covers a dropped file (`origin = upload`), a loaded sheet (`import`) and, once it is built, a file a guest sends through a share link (`share_link`). Today a share link only reads: see `data.md`, "What a share link reads". "Sorted" means `sorted_by` is filled in. The database refuses a lower level before that, whatever state the file is in. There is no default level. Level 3 and 4 never leave the Brain and never appear on a share link.

## On screen

A drop shows one line per file moving through Kept, Read, Sorted, Understood, in the Live place. Each file becomes a source dot. Its claims travel out of it as they are written.
