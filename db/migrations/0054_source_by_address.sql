set local hq.all_brains = 'on';

-- 0054: one source per address, and one origin for one text (contract list 3 line 6, ruled by Muhammed on 10 Dec
-- 2026, 10:07 PM, "Yes to all 19"; task R1.2, backlog P1-14). No row of a sealed table changes here; the file names
-- sealed tables, so it says so first.
--
-- A web page the Brain reads is one source per address: two saves of one address are one record. And one text under
-- two addresses (one press release on two news sites) is one origin: the later page names the first as the page whose
-- text it repeats, so it never counts as a second source that confirms the first.
--
--   record.address        the address in its compared form (scheme and host in small letters, no fragment, no closing
--                         slash: services/access/src/search/address.ts), for a web page read from the web (kind web,
--                         origin crawl). One record per address in a Brain. Set when the record is written and never
--                         changed. Null: a record made another way, or a page kept before 0054 (its url says where).
--   record.same_text_as   the first web page of this Brain whose text this page repeats: one origin. Set once, by code
--                         (the Sorter compares the two pages' passages), never changed or cleared after; never the
--                         page itself, never a page of another Brain, and always the first page of its origin: the
--                         page it names repeats no other, and a page that another names never takes one itself.
--                         Writers of one Brain take it in turn (a lock in the rule). When the page it names is erased,
--                         the key clears it.
--
-- The record service never writes either column (its column grants do not name them). A share link never reads them
-- (its column grant of 0002 does not name them). The fact rules do not change; the Sorter reads the origin when it says
-- a new fact confirms an older one (docs/contracts/data.md, "change_kind").

alter table record add column address text;
alter table record add column same_text_as uuid;
alter table record add constraint record_same_text_same_brain
  foreign key (brain_id, same_text_as) references record (brain_id, id) on delete set null (same_text_as);
alter table record add constraint record_same_text_not_itself check (same_text_as <> id);
create unique index record_one_address on record (brain_id, address) where address is not null;
create index record_same_text on record (brain_id, same_text_as) where same_text_as is not null;

create function record_source_rule() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.address is distinct from old.address then
    raise exception 'a page''s address is set when it is written and never changed' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and new.address is not null
     and (new.kind <> 'web' or new.origin <> 'crawl' or new.url is null or new.address = '') then
    raise exception 'an address keys a web page read from the web' using errcode = '23514';
  end if;
  -- Cleared only when the page it names is gone (an erase: the key sets it to null).
  if tg_op = 'UPDATE' and old.same_text_as is not null
     and new.same_text_as is distinct from old.same_text_as
     and not (new.same_text_as is null
              and not exists (select from public.record g where g.brain_id = old.brain_id and g.id = old.same_text_as)) then
    raise exception 'a page''s origin is set once and never changed' using errcode = '23514';
  end if;
  if new.same_text_as is not null and (tg_op = 'INSERT' or old.same_text_as is null) then
    -- One writer at a time per Brain: two pages that name each other, or a chain, at the same moment are never both
    -- taken (the checks below see only what others committed).
    perform pg_advisory_xact_lock(hashtextextended('record-origin:' || new.brain_id::text, 0));
    if new.kind <> 'web' or new.origin <> 'crawl' or not exists (
         select from public.record r
          where r.brain_id = new.brain_id and r.id = new.same_text_as
            and r.kind = 'web' and r.origin = 'crawl' and r.same_text_as is null)
       or exists (select from public.record c where c.brain_id = new.brain_id and c.same_text_as = new.id) then
      raise exception 'a page repeats the first web page of its origin, in its own Brain' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke execute on function record_source_rule() from public;
create trigger record_source_rule before insert or update of address, same_text_as on record
  for each row execute function record_source_rule();
