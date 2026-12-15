set local hq.all_brains = 'on';
-- 0090 (contract lines D-F1 and D-F11, Dosyalar; sheet 13, parts 1 and 2): running totals of a Brain's files per
-- folder, and the index the explorer's tree reads a folder's files by.
--
-- file_total  one row per Brain and folder path. A row counts every file at or under its path: the path '' is the
--             whole Brain, "Teklifler" holds "Teklifler/2026" too. Only the files the tree shows count: records of
--             origin upload, import or share_link that are not removed. Per row: files, bytes, the files at each of
--             the four reading levels (listed, searchable, reading, read: the four add up to files) and the files
--             with a fault (failed, needs_ocr, partial). `parent` is worked out by the database: the path one folder
--             up ('' for a top folder, null for the Brain's own row), so a folder's subfolders are one keyed read.
--             A row is never deleted while its Brain lives: a folder whose files all left keeps a row of zeros,
--             which the tree leaves out.
--
-- Who writes. The service that changes a file updates the totals of the file's folder and of each folder above it,
-- in the same piece of work as the change, as its last statement (insert ... on conflict do update, adding the
-- change), so the row lock is held only to the commit. The access service keeps a file, moves it, removes it and
-- starts and ends its Reader task; the record service reads it into passages or fails to. The rule for each is in
-- data.md ("Running totals of files"). A rebuild from the rows is the owner's, by a runner command (task S10).
--
-- The seal, as for every Brain table: the access service and the record service in the Brain they named; the erase
-- right reads and deletes; a share link has no right. A customer's session reads none (the counts hold files of
-- every level; the tree is not in a customer's face yet). No row of a sealed table changes here; the first line is
-- there because the file names one.

create table file_total (
  brain_id    uuid not null references brain (id),
  path        text not null constraint file_total_path
                check (path = '' or (char_length(path) <= 1000 and path !~ '(^/|/$|//)' and path !~ '[\x01-\x1f\x7f]')),
  parent      text generated always as (
                case when path = '' then null
                     when strpos(path, '/') = 0 then ''
                     else regexp_replace(path, '/[^/]*$', '') end) stored,
  files       int not null default 0 constraint file_total_files check (files >= 0),
  bytes       bigint not null default 0 constraint file_total_bytes check (bytes >= 0),
  listed      int not null default 0,
  searchable  int not null default 0,
  reading     int not null default 0,
  read        int not null default 0,
  faults      int not null default 0,
  updated_at  timestamptz not null default now(),
  -- Every file stands at one level, and a fault is a file's.
  constraint file_total_levels check (listed >= 0 and searchable >= 0 and reading >= 0 and read >= 0
                                      and listed + searchable + reading + read = files),
  constraint file_total_faults check (faults >= 0 and faults <= files),
  primary key (brain_id, path)
);
create index file_total_parent on file_total (brain_id, parent, path) where parent is not null;
comment on table file_total is
  'Running totals of a Brain''s files per folder path, the folder and everything under it (0090, D-F11).';

alter table file_total enable row level security;
alter table file_total force row level security;
create policy file_total_app on file_total for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy file_total_ingest on file_total for all to hq_ingest
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy file_total_maint on file_total for select to hq_maint using (true);
create policy file_total_maint_erase on file_total for delete to hq_maint using (true);
create policy file_total_member_wall on file_total as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy file_total_member_none on file_total as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy file_total_owner on public.file_total for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

-- Added and changed, never deleted, by the two services; parent is the database's.
grant select, insert (brain_id, path, files, bytes, listed, searchable, reading, read, faults, updated_at),
  update (files, bytes, listed, searchable, reading, read, faults, updated_at) on file_total to hq_app, hq_ingest;
grant select, delete on file_total to hq_maint;

-- The tree (D-F1, task S1) reads the files of one folder, 50 a page, by name: the files the tree shows, keyed by
-- folder (a file at the top has no path: ''), then title and id for the cursor. Plain `create index`: the runner
-- wraps a file in one transaction, and record is small today.
create index record_folder on record (brain_id, (coalesce(path, '')), title, id)
  where removed_at is null and origin in ('upload', 'import', 'share_link');
