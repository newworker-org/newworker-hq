set local hq.all_brains = 'on';

-- 0050: a "listed" thing (contract list 3 line 7, ruled by Muhammed on 10 Dec 2026, 10:07 PM, "Yes to all 19";
-- task R1.1, backlog P1-13). No row of a sealed table changes here; the file names sealed tables, so it says so first.
--
-- A row read by code from a company's public list (an office, a branch, a project) becomes a thing whose source is
-- that list's page. It has no fact and so no quote: it is the thing alone, "listed", counted apart from the things
-- that facts were checked about. The round's list reader writes it (services/access/src/work/list-reader.ts).
--
--   thing.listed_from   the web page record (kind web, read from the web: origin crawl or lookup) that listed it. Null:
--                       a thing made any other way. In the thing's own Brain (a key says so for every account), set
--                       when the thing is written and never changed or cleared after.
--   thing_listed_once   one listed thing per name and list page in a Brain, so a take that runs twice writes nothing twice.
--
-- A share link never reads the column (its column grant of 0002 does not name it). A listed thing has no claim, so no
-- count of facts or of checked facts ever includes it; the reads that draw things (the Map) are to show it apart, which
-- the screen tasks do (not this migration). None of the fact rules change.

alter table thing add column listed_from uuid;
alter table thing add constraint thing_listed_same_brain foreign key (brain_id, listed_from) references record (brain_id, id);
create unique index thing_listed_once on thing (brain_id, listed_from, name) where listed_from is not null;

create function thing_listed_from_rule() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.listed_from is distinct from old.listed_from then
      raise exception 'a thing''s list page is set when it is written and never changed' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.listed_from is not null and not exists (
       select from public.record r
        where r.brain_id = new.brain_id and r.id = new.listed_from
          and r.kind = 'web' and r.origin in ('crawl', 'lookup')) then
    raise exception 'a listed thing''s source is a web page read from the web' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function thing_listed_from_rule() from public;
create trigger thing_listed_from_rule before insert or update of listed_from on thing
  for each row execute function thing_listed_from_rule();
