set local hq.all_brains = 'on';
-- 0092 (line E14, the re-sort pass, 15 Dec 2026): one more kind of change set, `release_rule`, and one more line action,
-- `release`. The pass judges the facts that wait under the old Sorter rule again, by code only, and lets go of those
-- the new rule no longer holds, one file at a time (data/release.ts). Each file is one change set, so a person can
-- undo it from Geçmiş. No row of a sealed table changes here: only the two checks, replaced by name (the first line is there because the file names sealed tables).
--
-- 0023 wrote both checks as unnamed column checks, so their names are looked up in the catalog (the constraint on
-- change_set.kind that mentions 'resort_file', the one on change_set_line.action that mentions 'retire') and
-- dropped, and the new ones are made with fixed names.

do $$
declare c record;
begin
  for c in
    select con.conrelid::regclass::text as tbl, con.conname
      from pg_constraint con
     where con.contype = 'c'
       and ((con.conrelid = 'public.change_set'::regclass and pg_get_constraintdef(con.oid) like '%resort_file%')
         or (con.conrelid = 'public.change_set_line'::regclass and pg_get_constraintdef(con.oid) like '%retire%'
             and pg_get_constraintdef(con.oid) like '%action%'))
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

alter table change_set add constraint change_set_kind
  check (kind in ('fix', 'remove_file', 'replace_file', 'resort_file', 'release_rule'));
alter table change_set_line add constraint change_set_line_action
  check (action in ('retire', 'replace', 'release'));
