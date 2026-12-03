-- 0014: which build of the line of context made a passage's meaning.
--
-- Why: a passage's meaning can be made with the line of context (services/access/src/load/line.ts) or without
-- it. Until now nothing in a Brain said which, so the line could not be turned on for a live Brain.
--
-- What it holds: `meaning_line` is null when the meaning was made without the line, or when there is no
-- meaning. Otherwise it is the build name of the line, such as 'line-1'. The code that writes a meaning writes
-- it in the same statement.
--
-- A cleared meaning clears it too: when `meaning` becomes null (the body-change trigger of 0009 does that, or
-- someone sets it to null), `meaning_line` becomes null in the same statement. The trigger is for `passage`
-- only: `meaning_stale()` is shared with `claim`, which has no such column, and 0009 is not touched. The new
-- trigger's name sorts after `passage_meaning_stale`, so it runs after it and sees the cleared meaning.
--
-- Search does not read the column yet. Adding a column that may be null and has no default does not rewrite
-- the table.
set local hq.all_brains = 'on';

alter table passage add column meaning_line text;

create function passage_meaning_line_clear() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  new.meaning_line := null;
  return new;
end $$;

create trigger passage_meaning_stale_line before update on passage
  for each row
  when (new.meaning is null and new.meaning_line is not null)
  execute function passage_meaning_line_clear();
