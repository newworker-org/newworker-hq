set local hq.all_brains = 'on';

-- Two things of the meetings: the private calendar address, and the line that says why a meeting was moved or called off.

-- A private calendar address: one for each person of a customer, which a calendar program reads without a sign-in. The
-- address holds a long secret; only its SHA-256 is kept here. It gives every meeting's title, time and link, never an
-- agenda or a note. A new one ends the old, the end of the person's access ends it for good, and it gives nothing on a
-- day on which that person could not sign in.

create table hub_calendar (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  their_person  uuid not null,
  token_sha256  text not null constraint hub_calendar_token check (token_sha256 ~ '^[0-9a-f]{64}$') unique,
  ended_at      timestamptz,
  who           text not null,
  at            timestamptz not null,
  unique (customer_id, id),
  constraint hub_calendar_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id)
);
create unique index hub_calendar_live on hub_calendar (customer_id, their_person) where ended_at is null;
comment on table hub_calendar is 'A customer''s person''s private calendar address, as the hash of its secret (0114).';

alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings',
   'file', 'stage', 'stage_date', 'approval', 'delivery', 'test', 'test_result', 'draft', 'private_note',
   'meeting', 'meeting_person', 'point', 'note', 'decision', 'task', 'request', 'request_line',
   'document', 'measure', 'measure_value', 'system_access', 'letter', 'calendar'));

call hub_table('hub_calendar', 'calendar', array['ended_at']);
create trigger a_stamp before insert on hub_calendar for each row execute function hub_stamp();

-- A person reaches their own address and nobody else's, and never reads the hash back. An ended one stays ended.
create policy hub_calendar_hub on hub_calendar for select to hq_hub
  using (customer_id = (select hub_customer()) and their_person = (select hub_person()));
create policy hub_calendar_hub_new on hub_calendar for insert to hq_hub
  with check (customer_id = (select hub_customer()) and their_person = (select hub_person()) and ended_at is null);
create policy hub_calendar_hub_end on hub_calendar for update to hq_hub
  using (customer_id = (select hub_customer()) and their_person = (select hub_person()) and ended_at is null)
  with check (customer_id = (select hub_customer()) and their_person = (select hub_person()) and ended_at is not null);
grant select (customer_id, their_person, ended_at, at) on hub_calendar to hq_hub;
grant insert (customer_id, their_person, token_sha256), update (ended_at) on hub_calendar to hq_hub;

create function hub_calendar_ends() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.hub_calendar set ended_at = clock_timestamp()
   where customer_id = new.customer_id and their_person = new.their_person and ended_at is null;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
revoke execute on function hub_calendar_ends() from public;
create trigger e_calendar after update of until on customer_access for each row
  when (old.until is null and new.until is not null) execute function hub_calendar_ends();

-- What the address answers. It is asked with no sign-in, so it takes the hash and nothing else, and says nothing but the
-- meetings of the company of the person the address belongs to. Null: there is no such address, or it gives nothing now.
create function hub_calendar_read(p_token_sha256 text) returns jsonb language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  found jsonb;
begin
  perform set_config('hq.all_brains', 'on', true);
  select coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'starts_at', m.starts_at,
                     'minutes', m.minutes, 'link', m.link, 'cancelled', m.state = 'cancelled') order by m.starts_at, m.no)
                     from public.hub_meeting m where m.customer_id = k.customer_id), '[]'::jsonb)
    into found
    from public.hub_calendar k
   where k.token_sha256 = p_token_sha256 and k.ended_at is null
     and exists (select from public.customer_access a where a.customer_id = k.customer_id and a.their_person = k.their_person
                  and a.hub and a.until is null and public.customer_access_live(a.id));
  perform set_config('hq.all_brains', before, true);
  return found;
end $$;
revoke execute on function hub_calendar_read(text) from public;
grant execute on function hub_calendar_read(text) to hq_hub;

-- ---------- why a meeting changed ----------
-- The line the customer reads beside a meeting that was moved or called off. A later move writes over it; the log keeps
-- that the meeting changed.
alter table hub_meeting
  add column change_why text constraint hub_meeting_change_why check (char_length(change_why) between 1 and 300),
  add constraint hub_meeting_change_why_when check (change_why is null or moved_from is not null or state = 'cancelled');
drop trigger b_keeps on hub_meeting;
create trigger b_keeps before update on hub_meeting for each row execute function
  hub_keeps('title', 'product_id', 'starts_at', 'minutes', 'place', 'link', 'state', 'started_at', 'ended_at', 'note_state',
            'transcript_ok', 'change_why');
grant update (change_why) on hub_meeting to hq_app;
