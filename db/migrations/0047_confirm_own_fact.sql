-- 0047: a person may confirm (Onayla) a fact they wrote themselves (his ruling of 10 Dec 2026, 11:36 PM, "Yes, after
-- seeing the change", ledger line 429). It changes the rule of 0006 (claim_confirmer_not_writer) and of 0043
-- (claim_act_not_writer), which refused every confirmation by the fact's writer.
--
-- The rule now:
--   - A person may confirm a fact they wrote, after the screen has shown what it adds or replaces. Their name stays on
--     it and Geri al takes it back, as for any other confirmation.
--   - An agent never confirms a fact it wrote. A fact an agent wrote has `worker` set and no `created_by`.
--   - The confirmation is a person's own press on the screen, never through the agents' door or a service path.
--     The database tells that by the session: claim_act gets session_id, the sign-in session (0002) the press came
--     through. A confirm by the fact's writer needs that session, open, not past its end, and that person's own.
--     The agents' door never writes a session row (docs/contracts/data.md): it is not a sign-in.
--   - No switch per Brain.
--
-- 0006's check could only look at the claim's own row, so it becomes a trigger on claim. A claim whose confirmer is its
-- writer is taken when:
--   (a) the writer is a person (no worker on the fact), and a confirm act on this fact by that person, at exactly the
--       claim's confirmed_at, came through a session and is not undone; or
--   (b) it is a copy that replaces a fact carrying the same writer, the same confirmation and the same words
--       (file-actions.ts copies a fact, its trust and its confirmation, to another area). The original passed (a) or
--       (b) when it was written. While such a copy waits, the access service refuses Geri al on the original's confirm.
-- A confirmed fact's writer is never changed onto its confirmer.
--
-- What the database does not see: a session row that code running as the access service writes, reopens or borrows
-- from another tab of the same person. Against that, the access service's own rule holds (only the sign-in writes a
-- session, only the act route names one; test/session-paths.test.ts).
-- Everything else is refused, as before: an agent's fact, a Queue decision on one's own fact, any path without a
-- session. The refusal code stays 23514.
--
-- No row of a sealed table changes here; the file names sealed tables, so it says so first.
set local hq.all_brains = 'on';

alter table claim_act add column session_id uuid references session (id);
comment on column claim_act.session_id is
  'The sign-in session the press came through. Needed for a confirm by the fact''s own writer (0047).';

-- ---------- the act ----------
create or replace function claim_act_not_writer() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  -- A session named on any act is the acting person's own.
  if new.session_id is not null and not exists (
       select from public.session s where s.id = new.session_id and s.person_id = new.by_person) then
    raise exception 'an act names a session that is not its person''s' using errcode = '23514';
  end if;
  if new.act = 'confirm' and exists (
       select from public.claim c where c.brain_id = new.brain_id and c.id = new.claim_id and c.created_by = new.by_person) then
    if exists (select from public.claim c where c.brain_id = new.brain_id and c.id = new.claim_id and c.worker is not null) then
      raise exception 'a fact an agent wrote is never confirmed by its writer' using errcode = '23514';
    end if;
    if new.session_id is null or not exists (
         select from public.session s
          where s.id = new.session_id and s.person_id = new.by_person
            and s.ended_at is null and s.expires_at > clock_timestamp()) then
      raise exception 'a person confirms a fact they wrote only by their own press, in an open session'
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke execute on function claim_act_not_writer() from public;

-- ---------- the fact ----------
alter table claim drop constraint claim_confirmer_not_writer;

create function claim_confirmer_not_writer() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.confirmed_by is null or new.confirmed_by is distinct from new.created_by then
    return new;
  end if;
  -- A fact's writer is never changed onto its confirmer: the confirmation was given to someone else's fact.
  if tg_op = 'UPDATE' and old.created_by is distinct from new.created_by then
    raise exception 'a confirmed fact''s writer does not change to its confirmer' using errcode = '23514';
  end if;
  -- Unchanged on an update that only names the columns: nothing new is being confirmed.
  if tg_op = 'UPDATE' and old.confirmed_by is not distinct from new.confirmed_by
     and old.confirmed_at is not distinct from new.confirmed_at and old.created_by is not distinct from new.created_by
     and old.worker is not distinct from new.worker then
    return new;
  end if;
  if new.worker is null and exists (
       select from public.claim_act a
        where a.brain_id = new.brain_id and a.claim_id = new.id and a.act = 'confirm'
          and a.by_person = new.confirmed_by and a.at = new.confirmed_at and a.session_id is not null
          and not exists (select from public.claim_act_undo u where u.brain_id = a.brain_id and u.act_id = a.id)) then
    return new;
  end if;
  if tg_op = 'INSERT' and new.worker is null and new.replaces is not null and exists (
       select from public.claim o
        where o.brain_id = new.brain_id and o.id = new.replaces and o.worker is null
          and o.created_by = new.created_by and o.confirmed_by = new.confirmed_by
          and o.confirmed_at = new.confirmed_at
          and o.short is not distinct from new.short and o.body is not distinct from new.body
          and o.quote is not distinct from new.quote) then
    return new;
  end if;
  raise exception 'a fact is confirmed by its writer only by that person''s own press on the screen'
    using errcode = '23514';
end $$;
revoke execute on function claim_confirmer_not_writer() from public;
create trigger claim_confirmer_not_writer before insert or update of confirmed_by, confirmed_at, created_by, worker
  on claim for each row execute function claim_confirmer_not_writer();
