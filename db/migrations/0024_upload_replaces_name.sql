set local hq.all_brains = 'on';
-- 0024 (contract PR 3, change 2): an upload keeps the record it stands in for, and a file name has no slash.
--
-- What holds:
-- 1. upload.replaces: the record a new file stands in for, in the same Brain by key. A parts upload ends calls later,
--    at finish, so the id lives on the upload row from POST uploads to the end. After the new file is read, the access
--    service proposes a replace_file set from it.
-- 1b. The key sets `replaces` to null when the record is deleted (the erase right), and has an index of its own.
-- 2. upload.name: 1 to 255 characters, no control character and no slash. PostgreSQL text cannot hold NUL, so the
--    database needs no rule for it: the shape in packages/contracts refuses it before.
--
-- The access service already has select, insert and update on the whole table `upload`. The record service and a share
-- link have no grant on it, and get none here.

alter table upload add column replaces uuid;
-- on delete set null (replaces): the erase right deletes a removed record that a newer upload names, and the upload stays
-- with no `replaces` (PostgreSQL 15 or later; the image is pg16). The index keeps that delete from scanning all of upload.
alter table upload add constraint upload_replaces_same_brain foreign key (brain_id, replaces) references record (brain_id, id)
  on delete set null (replaces);
create index upload_replaces on upload (brain_id, replaces) where replaces is not null;

-- Not valid is not used: a name that already holds a slash stops this migration, and a person looks at it.
alter table upload drop constraint upload_name;
alter table upload add constraint upload_name check (char_length(name) between 1 and 255 and name !~ '[\x01-\x1f\x7f/]');
