-- 0061 (plan 6, task S2.1; contract list 1 line 16, "a cap per Brain in the money wrapper"): what is left of every
-- Brain's Ask reserve this month, for the house month's cap.
--
-- Work other than Ask stops at the house month less this, so every Brain's Ask still answers when the house month is
-- nearly gone (S3-12). Each reserve is the Ask reserve of the Brain's package in force on `today`, less what that
-- Brain's Ask (worker `ask_worker`) spent in the Brain's month [month_from, month_to) and holds now, never below 0.
-- Holds count as the house month counts them: a hold kept for a billed call with no step (audit action `unrecorded`,
-- its kept_usd) counts only in the month of its audit line. Only Brains that may work (life active or paused) count.
-- `skip` leaves one Brain out: an Ask call asks for the reserves of every other Brain, so one Brain's Ask never spends
-- another Brain's reserve; other work asks with skip null.
-- The months mix on purpose: the house month is the UTC month (its cap), a Brain's Ask reserve lives in its Brain's
-- month (Istanbul). In the hours the two differ the reserve is read for the Brain's month, the cautious side.
--
-- house_reserve runs with the caller's own rights (security invoker, as team_paused in 0053): no new owner-run
-- function, so probe p634 stands. `package` is sealed, so it names each Brain in turn for this transaction only
-- (set_config(..., true)), reads that Brain's package through the seal, and puts back the Brain that was named
-- before. It answers one house total, never a row per Brain. A customer's session (0052, hq.session named) may not
-- call it at all: it is refused (42501), and the wrapper never asks it there. One statement for the caller, so the money wrapper's work under the
-- month's lock stays the same size however many Brains there are. `task` and `run_step` are not sealed.
-- The runner asks for this line in any file that names a sealed table; this file changes no row.
set local hq.all_brains = 'on';

create function house_reserve(month_from timestamptz, month_to timestamptz, today date, ask_worker text, skip uuid,
                              unrecorded text)
  returns numeric language plpgsql volatile security invoker
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.brain', true), '');
  b record;
  total numeric := 0;
  one numeric;
begin
  if coalesce(current_setting('hq.session', true), '') <> '' then
    raise exception 'house_reserve is not for a customer''s session' using errcode = '42501';
  end if;
  for b in
    select x.id,
           (select coalesce(sum(s.cost_usd), 0) from public.run_step s
             where s.brain_id = x.id and s.worker = ask_worker and s.at >= month_from and s.at < month_to)
           + (select coalesce(sum(greatest(t.held_usd - coalesce(
                       (select sum(coalesce(a.detail->>'kept_usd', a.detail->>'held_usd')::numeric)
                          from public.audit a
                         where a.action = unrecorded and a.object = 'task:' || t.id::text
                           and not (a.at >= month_from and a.at < month_to)), 0), 0)), 0)
                from public.task t
               where t.brain_id = x.id and t.worker = ask_worker and t.held_usd > 0) as spent
      from public.brain x
     where x.life in ('active', 'paused') and x.id is distinct from skip
     order by x.id
  loop
    perform set_config('hq.brain', b.id::text, true);
    select greatest(p.ask_reserve_usd - b.spent, 0) into one
      from public.package p
     where p.brain_id = b.id and p.starts_on <= today and (p.ends_on is null or p.ends_on > today)
     order by p.starts_on desc limit 1;
    if found then total := total + one; end if;
  end loop;
  -- Put back the Brain the caller named. An error above needs no handler: it rolls back the transaction (or the
  -- caller's savepoint), and that undoes every set_config(..., true) made here.
  perform set_config('hq.brain', before, true);
  return total;
end $$;
revoke execute on function house_reserve(timestamptz, timestamptz, date, text, uuid, text) from public;
grant execute on function house_reserve(timestamptz, timestamptz, date, text, uuid, text) to hq_app;
