set local hq.all_brains = 'on';
-- 0086 (task F5.10, from the review of F5.7; the coordinator's note of 14 Dec 2026, under esad's "Yes to the six"): a
-- customer's question takes the Brain's Ask lock, the lock a prospect's question takes in share_ask() (0083), and its
-- Ask reserve is weighed again under that lock, in the transaction that writes the question.
--
-- Until now the access service weighed a customer's reserve on our side (askRefusal, data/money.ts askReserveLeft) in
-- one transaction and wrote the question in the customer's own session in another. Two questions at once, or a
-- customer's and a prospect's at once, could each see room for one and both be written past the reserve.
--
-- ask_room(month_from, month_to, month_today)  for a customer's session only (hq.session named; the Brain is its
--               membership's, member_brain()). It takes pg_advisory_xact_lock(hashtext('ask:' || brain id)), held to
--               the end of the caller's transaction, then answers whether the Brain's Ask reserve for the month has
--               room left, counted as data/money.ts askReserveLeft and share_ask() count it: the reserve of the package
--               in force on month_today, less what the Answerer spent in the month, holds now, and the budget of its
--               Ask tasks not started yet. No package in force: false (no reserve, no question). It answers a yes or
--               no, never an amount (a customer's work never reads money). Called with no customer's session, it
--               refuses (42501): our own questions have no reserve.
--
-- It runs as its owner, so the customer's session still reads nothing of package, run_step, task or audit itself;
-- only hq_app may run it. No row of a sealed table changes; the first line is there because the file names them.

create function ask_room(month_from timestamptz, month_to timestamptz, month_today date) returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before   text := coalesce(current_setting('hq.all_brains', true), '');
  of_brain uuid;
  v_left   numeric;
begin
  if coalesce(current_setting('hq.session', true), '') = '' then
    raise exception 'ask_room weighs a customer''s question only' using errcode = '42501';
  end if;
  if month_from is null or month_to is null or month_today is null then
    raise exception 'ask_room needs the Brain''s month' using errcode = '22023';
  end if;
  of_brain := public.member_brain();
  if of_brain is null then return false; end if;
  -- The lock of share_ask(): a customer's question and a prospect's are counted one after the other.
  perform pg_advisory_xact_lock(hashtext('ask:' || of_brain::text));
  perform set_config('hq.all_brains', 'on', true);
  select greatest(0, p.ask_reserve_usd
           - (select coalesce(sum(s.cost_usd), 0) from public.run_step s
               where s.brain_id = p.brain_id and s.worker = 'answerer' and s.at >= month_from and s.at < month_to)
           - (select coalesce(sum(greatest(t.held_usd - coalesce(
                       (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                          from public.audit a
                         where a.action = 'task.unrecorded' and a.object = 'task:' || t.id::text
                           and not (a.at >= month_from and a.at < month_to)), 0), 0)), 0)
                from public.task t where t.brain_id = p.brain_id and t.worker = 'answerer' and t.held_usd > 0)
           - (select coalesce(sum(t.budget_usd), 0) from public.task t
               where t.brain_id = p.brain_id and t.worker = 'answerer' and t.held_usd = 0
                 and t.state in ('queued', 'running', 'waiting')))
    into v_left
    from public.package p
   where p.brain_id = of_brain and p.starts_on <= month_today and (p.ends_on is null or p.ends_on > month_today)
   order by p.starts_on desc
   limit 1;
  perform set_config('hq.all_brains', before, true);
  return v_left is not null and v_left > 0;
end $$;

revoke execute on function ask_room(timestamptz, timestamptz, date) from public;
grant execute on function ask_room(timestamptz, timestamptz, date) to hq_app;
