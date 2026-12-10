set local hq.all_brains = 'on';
-- 0031 (contract PR 4, C13; review of C13a, musts 1 and 2): a guest reads only what a person approved, and when its
-- link runs out.
--
-- 1. A share link reads the facts of the frozen room edition it was made for: the facts that edition cites
--    (report_claim rows with used), and the things, records and passages they rest on, which the rules of 0002 already
--    tie to the claims a link may read. A fact marked for the room after that edition was frozen is not one of them, so
--    it is not on the guest's Map until a person approves a new edition and a new link is made for it. A link with no
--    report reads no fact. The other conditions of 0006 stay as they were.
-- 2. share_expires_at() gives the guest the end of its own open link, for the page's "valid until" line. It reads one
--    column of one row, the link the request holds, and nothing when the link is not open.
--
-- No row of a sealed table changes (the first line is there because the file names sealed tables). The guest account
-- gets no new right on a table.

-- The claim ids the link's own frozen room edition cites (level 2 or lower, as share_room_report() asks). Runs as its owner (the guest has no right on report or
-- report_claim) and puts hq.all_brains back, as share_room_report() does. Empty when the link is not open or shows no
-- report.
create function share_claims() returns setof uuid language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before  text := coalesce(current_setting('hq.all_brains', true), '');
  link    uuid := public.share_link_id();
begin
  if link is null then return; end if;
  perform set_config('hq.all_brains', 'on', true);
  return query
    select rc.claim_id
      from public.share_link l
      join public.report r on r.brain_id = l.brain_id and r.id = l.report_id
      join public.report_claim rc on rc.brain_id = r.brain_id and rc.report_id = r.id
     where l.id = link and r.room and r.frozen and r.sensitivity <= 2 and rc.used;
  perform set_config('hq.all_brains', before, true);
end $$;

alter policy claim_share on claim to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2 and state = 'live' and seen_by = 'room'
         and trust in ('checked', 'confirmed')
         and section_code = any ((select public.share_sections())::text[])
         and id in (select public.share_claims()));  -- one call a statement, looked up as a hash

create function share_expires_at() returns timestamptz language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.expires_at from public.share_link l where l.id = public.share_link_id()
$$;

revoke execute on function share_claims(), share_expires_at() from public;
grant execute on function share_claims(), share_expires_at() to hq_share;
