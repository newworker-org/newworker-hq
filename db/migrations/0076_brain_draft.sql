set local hq.all_brains = 'on';
-- 0076 (plan 1, task R5.2; contract list 1 line 2, list 3 lines 9 and 10, approved by Muhammed on 10 Dec 2026): a
-- company Brain is a draft (Taslak) until one person approves it (Onayla), and no share link is made before that.
--
-- On brain (no row changes: every Brain starts as a draft, and stays one until a person approves it):
--   approved_at, approved_by   when and by whom Onayla was pressed. Both or neither. A Brain is a draft while
--                              approved_at is empty. The access service writes them; a customer's session never does
--                              (0052 lets a session change no Brain).
--
-- On queue_item:
--   clash_kind   what kind of clash a person said a clash is (list 3 line 9). Empty: not judged yet.
--                over_time   a change over time: a newer figure replaced an older one. It never blocks Onayla.
--                sources     two sources disagree. While its item is open, Onayla is refused.
--                reading     our own reading fault. While its item is open, Onayla is refused.
--
-- On claim (list 3 line 10), the draft's baskets. Every column starts empty, and an empty one means "goes out as usual":
--   basket       ours: stays with us only ("yalnızca bizde"); ask: we ask them first ("onlara sor").
--   hold_reason  why a fact is held: theirs_failure (a failure of theirs), rival (it names a rival), plumbing (how
--                the work runs inside), by_hand (a person held it). Basket ours needs one.
--   let_out_by   the person who let a held fact out by hand: only with a reason and no basket.
-- "engellendi" (a place refused us) is the looked rows of state blocked (0071); no claim column holds it.
--
-- share_link: a row is refused (HQ004) while its Brain is a draft. The trigger asks the brain table in its own words,
-- never through a SQL function: a function's cached plan would keep the first caller's row rules.
--
-- A customer's session writes none of the new claim and queue_item columns (42501), in its own Brain either.

-- ---------- 1. a Brain's approval ----------
alter table brain add column approved_at timestamptz;
alter table brain add column approved_by uuid references person (id);
alter table brain add constraint brain_approved_whole check ((approved_at is null) = (approved_by is null));
grant update (approved_at, approved_by) on brain to hq_app;

-- ---------- 2. the kind of a clash ----------
alter table queue_item add column clash_kind text
  constraint queue_item_clash_kind check (clash_kind in ('over_time', 'sources', 'reading'));

-- ---------- 3. the draft's baskets ----------
alter table claim add column basket text
  constraint claim_basket check (basket in ('ours', 'ask'));
alter table claim add column hold_reason text
  constraint claim_hold_reason check (hold_reason in ('theirs_failure', 'rival', 'plumbing', 'by_hand'));
alter table claim add column let_out_by uuid references person (id);
alter table claim add constraint claim_ours_says_why check (basket is distinct from 'ours' or hold_reason is not null);
alter table claim add constraint claim_let_out_held
  check (let_out_by is null or (hold_reason is not null and basket is null));

-- ---------- 4. no share link for a draft ----------
create function share_link_needs_approval() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (select from public.brain b where b.id = new.brain_id and b.approved_at is not null) then
    raise exception 'this Brain is a draft: a person approves it (Onayla) before it is shared' using errcode = 'HQ004';
  end if;
  return new;
end $$;
revoke all on function share_link_needs_approval() from public;
create trigger share_link_needs_approval before insert on share_link
  for each row execute function share_link_needs_approval();

-- ---------- 5. a customer's session sorts no draft ----------
create function draft_marks_ours_only() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if coalesce(current_setting('hq.session', true), '') <> '' then
    raise exception 'a customer''s session does not sort a draft' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function draft_marks_ours_only() from public;
create trigger claim_draft_marks_add before insert on claim for each row
  when (new.basket is not null or new.hold_reason is not null or new.let_out_by is not null)
  execute function draft_marks_ours_only();
create trigger claim_draft_marks_change before update of basket, hold_reason, let_out_by on claim
  for each row execute function draft_marks_ours_only();
create trigger queue_item_clash_kind_add before insert on queue_item for each row
  when (new.clash_kind is not null) execute function draft_marks_ours_only();
create trigger queue_item_clash_kind_change before update of clash_kind on queue_item
  for each row execute function draft_marks_ours_only();

-- The draft's read: the open clash items of a Brain, few.
create index queue_clash_open on queue_item (brain_id) where kind = 'clash' and state = 'open';
-- The baskets, few: the facts held or asked about.
create index claim_in_basket on claim (brain_id, basket) where basket is not null;
