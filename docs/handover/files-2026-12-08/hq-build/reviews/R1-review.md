# Review of PR 186, `t/R1-xlsx-stored-name` (finding 1 of run6: every Excel file "damaged")

Read: CLAUDE.md, the brief, the diff (`sheets.py`, new `tests/test_stored_names.py`), and around it
`reader/core.py`, `reader/detect.py`, `formats/ooxml.py`, `reading/isolate.py` (`_hand_over`),
`runner.py` (`_first_read`, `_copy_of`), `reader/result.py` (limits). Nothing was run.

What the fix does, checked:
- The kind is still decided by `detect.detect` from the first and last 8 KB, then the record's
  name and type as hints only (`runner._hints` passes the record's name, not the key). The stored
  key never decides. Good.
- `_open_book` hands openpyxl an open file object. openpyxl only checks the extension for a path;
  `ZipFile` on a file object reads members by seeking. `read_only=True` is kept on both opens, so
  rows still stream one by one; the whole workbook is not loaded. A file over 50 MB
  (`max_whole_bytes`) is refused before openpyxl, as before, so a 200 MB sheet never reaches it.
- The stream is closed on every path: on a failure inside `load_workbook` (`except BaseException`)
  and in both `finally` blocks. `ZipFile` does not own a passed file object, so the explicit close
  is needed and is there.
- `.xlsm` / `.xltx` / `.xltm`: they pass detection (`xl/workbook.xml`) and the gate
  (`_BOOK_TYPES`), and openpyxl takes them from a file object. They now read; before, an `.xlsm`
  failed for the same reason as `.xlsx`.
- `.xls`: OLE header, `skipped` with "an old Office file (.doc, .xls, .ppt) or an Office file with
  a password". Honest, unchanged.
- A zip that is not a workbook: `skipped`, "a kind we do not read: a zip file" (tested). A zip that
  carries a fake `xl/workbook.xml` goes through the gate and ends `damaged` from openpyxl. Fine.
- No existing test was changed, loosened or deleted. The new tests store through `raw_key`,
  `LocalStorage` and `R2Storage` on the fake R2, assert the copy has an empty suffix, and the child
  test goes through `runner._copy_of` and `read_in_child` as the runner does. Without the fix the
  xlsx cases would end `damaged`, so the tests do catch the fault. No CLAUDE.md rule is broken.

## Findings

1. **should-fix**, `services/record/src/record_service/reader/formats/sheets.py`, `_put_saved_values`,
   the `finally` block (about line 247): `stream.close()` is written twice. Harmless (close is
   idempotent), but it reads as a mistake. Also in both `finally` blocks, if `book.close()` raises,
   `stream.close()` is skipped and the file handle leaks until the child exits. Smallest fix: one
   `stream.close()`, and nest it: `try: book.close() finally: stream.close()` (or use
   `with path.open("rb") as stream:` around each read and drop the tuple return).

2. **should-fix**, `services/record/tests/test_stored_names.py`,
   `test_the_workbook_is_opened_from_a_file_not_held_whole_in_memory`: the spy checks only that the
   source is not bytes, `BytesIO`, a `str` or a `Path`. It does not check the one thing that keeps a
   large sheet out of memory: `read_only=True`. A later change that drops `read_only` passes this
   test. Smallest fix: record `kwargs` in the spy and assert `kwargs.get("read_only") is True` for
   every call (and that the stream is closed after `read_file` returns).

3. **should-fix**, `services/record/tests/test_stored_names.py`, `KINDS`: the brief asks about
   `.xlsm`, legacy `.xls` and `.ods`; none is in the table. Add an `.xlsm` (macro-enabled content
   type in `[Content_Types].xml`) that must read, an OLE-header `.xls` that must be `skipped` with the
   old-Office reason, and an `.ods` that must be `skipped`.

4. **should-fix** (not a regression), `reader/detect.py` / `reader/core.py` `_NOT_READ`: an `.ods`
   (or `.odt`, `.odp`) is a zip with no OOXML part, so it is skipped as "a kind we do not read: a zip
   file". That is not quite honest to the person who uploaded a spreadsheet. Smallest fix: in
   `detect`, a zip whose first member is `mimetype` holding `application/vnd.oasis.opendocument`
   gets its own kind, with the reason "an OpenDocument file (.odt, .ods, .odp)". Can follow in its
   own task.

5. **should-fix** (tidy), `test_an_excel_file_with_two_sheets_is_read_after_an_upload_and_in_the_child`
   takes `monkeypatch` and never uses it. Note also that as a non-root test it does not pass through
   `isolate._hand_over` (the copy named `file`), so that path is covered only by the fact that the
   reader no longer looks at any name. Acceptable; say so in the PR text.

No must-fix found.

merge after fixes
