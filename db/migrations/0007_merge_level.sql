-- 0007: a merged thing takes the higher level.
--
-- Why: thing_level (0002) works a thing's level out from its kind, its section's floor and
-- sensitivity_stated. It never read merged_into. So a level-1 company that took in a level-3 one
-- stayed level 1, and so did the claims about it. Writing sensitivity_stated on the survivor would
-- hide that and break exact undo: a stated level stays when the merge is undone.
--
-- The rule: a thing's level is the highest of what thing_level gives it and the levels of every thing
-- whose merged_into is this thing. The database works it out. Code never writes it. Undo, which clears
-- merged_into, puts both levels back exactly. A chain (A into B into C) gives C the highest of the three,
-- because B's level already holds A's. A loop of merges is refused.
-- The claims that name a thing follow its level through thing_level_changed (0002), as before.
-- What it means for a writer: docs/contracts/data.md, "Levels".
--
-- This file names a sealed table (thing) and changes its rows. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. the level, and no loop ----------
-- Runs after thing_level on every insert and update of a thing (triggers of one kind run in the order of
-- their names). It only raises what thing_level gave.
--
-- No loop: the chain of merges above this thing is walked, and a step back to this thing is refused. Each
-- step is read "for share", so a writer that is merging the other way at the same moment waits, and then
-- sees this merge and is refused. Or PostgreSQL stops one of the two as a deadlock, and it may try again.
--
-- Two writers at the same moment, on the levels. Every change that could move this thing's level (a thing
-- merged in or taken out, a merged-in thing's level going up or down) also updates this thing's row, in the
-- same transaction (part 2). A row is updated by one writer at a time, and under "read committed" the
-- second one runs this function again after the first has committed, on a fresh view. So the level it
-- reads from the merged-in things is never an old, lower one. Same rule as 0002, section_floor.
-- The things merged into one thing are looked up on every write of a thing. Most things are merged into
-- nothing, so only the merged ones are in this index.
create index thing_merged_into on thing (merged_into) where merged_into is not null;

create function thing_merged_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  step   uuid := new.merged_into;
  steps  int  := 0;
  higher smallint;
begin
  while step is not null loop
    if step = new.id then
      raise exception 'a thing cannot be merged into itself, or into a thing that is merged into it' using errcode = 'HQ002';
    end if;
    steps := steps + 1;
    if steps > 1000 then
      raise exception 'a chain of more than 1000 merges' using errcode = 'HQ002';
    end if;
    -- A thing this role cannot see ends the walk. The key thing_merged_same_brain then refuses the row.
    select t.merged_into into step from public.thing t where t.id = step for share;
    if not found then step := null; end if;
  end loop;

  select max(t.sensitivity) into higher from public.thing t where t.merged_into = new.id;
  new.sensitivity := greatest(new.sensitivity, coalesce(higher, 1));
  return new;
end $$;
create trigger thing_merged_level before insert or update on thing
  for each row execute function thing_merged_level();

-- ---------- 2. the thing it is merged into follows ----------
-- When a thing is merged in, taken out (undo), moved to another survivor, or its level changes while it is
-- merged, each survivor it names, now or before, works its level out again. A survivor whose level then
-- changes moves its own survivor in turn (a chain), and the claims that name it (thing_level_changed).
-- It runs as whoever changed the thing: the access service in its Brain, or the owner inside
-- section_floor_changed. A survivor is always in the same Brain (thing_merged_same_brain), so no right
-- wider than the writer's own is needed.
create function thing_merged_moves() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and old.merged_into is not null and old.merged_into is distinct from new.merged_into then
    update public.thing set sensitivity = sensitivity where id = old.merged_into;
  end if;
  if new.merged_into is not null then
    update public.thing set sensitivity = sensitivity where id = new.merged_into;
  end if;
  return null;
end $$;
create trigger thing_merged_moves after insert on thing
  for each row when (new.merged_into is not null) execute function thing_merged_moves();
create trigger thing_merged_moves_on_update after update on thing
  for each row when (old.merged_into is distinct from new.merged_into or old.sensitivity is distinct from new.sensitivity)
  execute function thing_merged_moves();

-- ---------- 3. things merged before this file ----------
-- No code merges things yet, so there should be none. If there are, a loop among them stops this file,
-- and every survivor works its level out again (a chain follows through part 2).
do $$
begin
  if exists (
    with recursive up (id, at) as (
      select t.id, t.merged_into from public.thing t where t.merged_into is not null
      union all
      select up.id, t.merged_into from up join public.thing t on t.id = up.at where t.merged_into is not null
    ) cycle at set looped using path
    select from up where up.at = up.id or looped) then
    raise exception '0007: things that are merged in a loop. Undo one of those merges, then run this file again' using errcode = 'HQ002';
  end if;
end $$;
update thing set sensitivity = sensitivity where id in (select merged_into from thing where merged_into is not null);
