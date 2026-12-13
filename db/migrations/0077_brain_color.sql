-- 0077 (task F3.1; contract line F3.1, esad's yes of 13 Dec 2026, 2:32 PM): a Brain's colour, stored.
--
-- brain.color  the Brain's colour square: one of the six data colours, data-1 to data-6 (the same token names a
--              Brain's own section uses since 0039). Our own Brain (kind own) has none; every other Brain has one.
--              The screen drew a colour made up from the id; stored, it never changes when the list changes.
--
-- A new Brain gets its colour when it is made, in the same statement: the trigger brain_color_pick gives the colour
-- that the fewest Brains have, counting only Brains that are not archived (life active or paused), and on a tie the
-- lowest number. It gives one only where the insert gave none, so every path that makes a Brain (makeBrain, the seed,
-- the sample company, the tests) gets one without naming it. Two Brains made at the same moment wait for each other
-- (a lock for the length of the transaction), so the second counts the first.
--
-- The rows already here get theirs once, round robin data-1 to data-6 in the order they were made (created_at, id).
--
-- Rights: the access service reads it and gives it only at creation (its insert right is on the whole table; it has
-- no update right on the column, so nothing changes a colour after). Upkeep reads it (select on the whole table). The
-- record service and a share link read brain by named columns: they get nothing new.
-- `brain` is not a sealed table, so the file needs no "hq.all_brains" line.

alter table brain add column color text
  constraint brain_color check (color in ('data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6'));

update brain b set color = 'data-' || (1 + (n.pos - 1) % 6)::text
  from (select id, row_number() over (order by created_at, id) as pos from brain where kind <> 'own') n
 where b.id = n.id;

alter table brain add constraint brain_color_own check ((kind = 'own') = (color is null));

-- Gives a Brain that is not our own the least used colour, when the insert named none. Runs as the owner: it counts
-- every Brain, also those a customer's session would not see, and answers nothing but the colour it sets.
create function brain_color_pick() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.kind = 'own' or new.color is not null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('public.brain.color', 0));
  select c.color into new.color
    from (values ('data-1'), ('data-2'), ('data-3'), ('data-4'), ('data-5'), ('data-6')) as c (color)
    left join public.brain b on b.color = c.color and b.life in ('active', 'paused')
   group by c.color
   order by count(b.id), c.color
   limit 1;
  return new;
end $$;
revoke execute on function brain_color_pick() from public;

create trigger brain_color_pick before insert on brain
  for each row execute function brain_color_pick();
