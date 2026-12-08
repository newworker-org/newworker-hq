-- 0030 (contract PR 4, C13; S4 need 8): a lock leaves a trail.
--
-- share_unlock() writes one audit line, share_link.locked, with { tries } only, in the statement that locks the link.
-- The guest account cannot write audit; the function runs as its owner, as before. No other answer writes a line, and
-- the line holds no hash, no code and no token. Everything else of the function is as 0017 wrote it.

create or replace function share_unlock() returns text language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  link   public.share_link%rowtype;
  typed  text := nullif(current_setting('hq.share_code_sha256', true), '');
begin
  select l.* into link from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
   for update of l;
  if not found then return 'none'; end if;
  if link.locked_at is not null then return 'locked'; end if;
  if link.code_sha256 is not null and link.code_sha256 = typed then return 'ok'; end if;
  update public.share_link l set tries = l.tries + 1,
         locked_at = case when l.tries + 1 >= 10 then clock_timestamp() end
   where l.id = link.id returning l.locked_at, l.tries into link.locked_at, link.tries;
  if link.locked_at is not null then
    insert into public.audit (person_id, action, object, detail)
      values (null, 'share_link.locked', 'share_link:' || link.id::text, jsonb_build_object('tries', link.tries));
    return 'locked';
  end if;
  return 'wrong';
end $$;
