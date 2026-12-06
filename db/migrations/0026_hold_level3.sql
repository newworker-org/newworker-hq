set local hq.all_brains = 'on';
-- 0026 (contract PR 3, change 17): a switch for each Brain that holds back level 3 text from the model, and the reason code it writes.
--
-- 1. brain.hold_level3: false by default. The access service (hq_app) may set it, and nobody else may read or write it:
--    the record service and a share link read the table `brain` by a list of columns (0002) and get nothing new.
-- 2. The reason code `held_back` joins REASON_CODES. The database checks that list on three columns, so each check is
--    dropped and made again with the new list.
-- Making a check again scans the whole table under a lock: writes to run_step, upload and record_part wait until the
-- migration ends. On a large Brain, run it at a quiet hour.
-- A step skipped for this reason sends nothing and moves no money (events.md, "Personal data and the model").

alter table brain add column hold_level3 boolean not null default false;
grant update (hold_level3) on brain to hq_app;

alter table run_step drop constraint run_step_reason_check;
alter table run_step add constraint run_step_reason_check check (reason in ('cap', 'no_room', 'paused', 'brain_archived', 'held_back', 'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors', 'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error', 'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate', 'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other'));
alter table upload drop constraint upload_reason_check;
alter table upload add constraint upload_reason_check check (reason in ('cap', 'no_room', 'paused', 'brain_archived', 'held_back', 'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors', 'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error', 'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate', 'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other'));
alter table record_part drop constraint record_part_reason_check;
alter table record_part add constraint record_part_reason_check check (reason in ('cap', 'no_room', 'paused', 'brain_archived', 'held_back', 'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors', 'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error', 'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate', 'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other'));
