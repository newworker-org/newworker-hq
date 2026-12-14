set local hq.all_brains = 'on';
-- 0087 (task F11.3; gaps 3 and 4 of the F10 card, esad's "Yes, all nine" of 14 Dec 2026, 4:03 PM Istanbul): what a
-- prospect's page needs to draw Beyne sor before the first question, and a closed link told apart.
--
-- 1. share_ask_state(): for the link of the request (share_link_id(), so only after the right code on an open link),
--    { on, cap, left }: whether the link takes questions (allow_answers), how many questions each link of its Brain
--    may ask (brain.guest_questions), and how many it has left: the cap less the questions asked through it, and 0
--    once its questions spent or hold brain.guest_usd (share_link_spend, the count share_ask() refuses on) or when it
--    takes none. Null with no open link of its own. "Kalan soru 17" on the page, and no bar on an old link.
-- 2. share_closed(): true when the request's token and code name a link that is closed: revoked, past its end, or of a
--    Brain that is archived or deleted. Only with the right code, so a guessed token learns nothing it did not know;
--    no try is counted (share_unlock() already answered "none" and counted nothing). The access service then answers
--    410 link_closed in place of 404: "Bu bağlantı artık açık değil."
--
-- Rights: the guest account may run both (two more share functions, p267); nobody else. No row changes.

create function share_ask_state() returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before  text := coalesce(current_setting('hq.all_brains', true), '');
  v_link  uuid := public.share_link_id();
  v_on    boolean;
  v_cap   int;
  v_usd   numeric;
  v_asked int;
  v_spent numeric;
begin
  if v_link is null then return null; end if;
  select l.allow_answers, b.guest_questions, b.guest_usd into v_on, v_cap, v_usd
    from public.share_link l join public.brain b on b.id = l.brain_id
   where l.id = v_link;
  -- answer is sealed by its Brain; the link names one Brain, and the count reads only that link's rows.
  perform set_config('hq.all_brains', 'on', true);
  select count(*)::int into v_asked from public.answer a where a.link_id = v_link;
  v_spent := public.share_link_spend(v_link);
  perform set_config('hq.all_brains', before, true);
  return jsonb_build_object(
    'on', v_on,
    'cap', v_cap,
    'left', case when not v_on or v_spent >= v_usd then 0 else greatest(v_cap - v_asked, 0) end);
end $$;

create function share_closed() returns boolean language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select 1 from public.share_link l join public.brain b on b.id = l.brain_id
     where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
       and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '')
       and (l.revoked_at is not null or l.expires_at <= clock_timestamp() or b.life not in ('active', 'paused')))
$$;

revoke execute on function share_ask_state(), share_closed() from public;
grant execute on function share_ask_state(), share_closed() to hq_share;
