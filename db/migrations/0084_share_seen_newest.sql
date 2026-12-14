set local hq.all_brains = 'on';
-- 0084 (contract line F7.6, item 18 of the card of 14 Dec 2026, esad's "Yes to the six", 2:09 PM): "Kim ne gördü"
-- keeps the newest note of each minute, not the first.
--
-- A visitor's page notes a part when it comes into view and again, with its seconds, when it leaves it (or when the
-- tab closes). Until now the access service kept the first note of each minute for a link and a part and dropped the
-- rest, so a part looked at for under a minute kept no seconds, and the last minute before a tab closed was lost.
--
-- share_seen(part, seconds)  one note of a part of the page, for the link of the request (share_link_id()). In each
--                            minute of the clock (UTC) a link keeps at most one row for each part: the first note
--                            of the minute adds it; a later note in the same minute moves that row to its own moment
--                            and, when it gives seconds, to its seconds (a note with no seconds keeps the ones the row
--                            has). Two notes at once wait on one lock for the link and the part. It answers false
--                            and writes nothing when the request names no open link. It runs as the owner, so the
--                            guest account still reads nothing of share_open and changes no row itself; only the
--                            guest account may call it. The part is checked here (the table's check holds only on an
--                            insert).
--
-- No new column and no index: share_open_link (link_id, at) of 0079 finds the minute's row. The guest keeps its
-- insert grant of 0002 and 0081 (the page open still writes its row directly).
--
-- share_open is not sealed and no row of a sealed table changes. The first line is there because the runner asks it
-- of every file that names a sealed table, as these comments do.

create function share_seen(note_part text, note_seconds integer) returns boolean language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  link uuid := public.share_link_id();
  moved int;
begin
  if note_part is null or note_part not in ('map', 'report', 'card', 'questions') then
    raise exception 'a part is one of map, report, card and questions' using errcode = '23514';
  end if;
  if note_seconds is not null and (note_seconds < 0 or note_seconds > 86400) then
    raise exception 'seconds are 0 to 86400' using errcode = '23514';
  end if;
  if link is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('seen:' || link::text || ':' || note_part));
  update public.share_open
     set at = now(), seconds = coalesce(note_seconds, seconds)
   where link_id = link and part = note_part
     and at >= date_trunc('minute', now() at time zone 'UTC') at time zone 'UTC'
     and at < (date_trunc('minute', now() at time zone 'UTC') + interval '1 minute') at time zone 'UTC';
  get diagnostics moved = row_count;
  if moved = 0 then
    insert into public.share_open (link_id, part, seconds) values (link, note_part, note_seconds);
  end if;
  return true;
end $$;

revoke all on function share_seen(text, integer) from public;
grant execute on function share_seen(text, integer) to hq_share;
