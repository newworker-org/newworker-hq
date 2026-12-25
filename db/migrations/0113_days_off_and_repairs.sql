set local hq.all_brains = 'on';

-- Days on which nobody works, and what a check of the hub found: a person's last day ends at midnight where the customer
-- is, an answer's hour is worked out for any input, a stored file's place never leaves its company's folder, and nothing
-- tells whether another company exists.

-- ---------- a day begins where the customer is ----------
create function customer_day(p_time_zone text) returns date language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select (now() at time zone p_time_zone)::date
$$;
comment on function customer_day(text) is 'Today where a customer is (0113). Every rule about a first or a last day asks this, never current_date: that is the day of the connection.';
revoke execute on function customer_day(text) from public;
grant execute on function customer_day(text) to hq_app, hq_hub;

-- Two of 0108's and one of 0109's, with the customer's day.
create or replace function customer_door() returns table (customer_id uuid, their_person uuid, hub boolean, panel boolean)
  language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query select a.customer_id, a.their_person, a.hub, a.panel
    from public.customer_access a
    join public.customer c on c.id = a.customer_id
    join public.customer_person p on p.customer_id = a.customer_id and p.id = a.their_person
   where a.person_id = public.member_person() and a.until is null and p.erased_at is null
     and p.active_from <= public.customer_day(c.time_zone) and coalesce(p.active_until >= public.customer_day(c.time_zone), true);
  perform set_config('hq.all_brains', before, true);
end $$;

create or replace function customer_access_live(p_access uuid) returns boolean language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  live boolean;
begin
  perform set_config('hq.all_brains', 'on', true);
  live := exists (select from public.customer_access a
                   join public.customer c on c.id = a.customer_id
                   join public.person s on s.id = a.person_id and s.role = 'customer' and s.disabled_at is null
                   join public.customer_person p on p.customer_id = a.customer_id and p.id = a.their_person
                  where a.id = p_access and a.until is null and p.erased_at is null
                    and p.active_from <= public.customer_day(c.time_zone) and coalesce(p.active_until >= public.customer_day(c.time_zone), true));
  perform set_config('hq.all_brains', before, true);
  return live;
end $$;

create or replace function hub_may_answer(p_stage uuid) returns boolean language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me uuid := public.hub_person();
begin
  return exists (select from public.hub_stage s join public.customer c on c.id = s.customer_id
                  where s.id = p_stage and (s.approver = me or exists (
    select from public.customer_duty d where d.customer_id = s.customer_id and d.side = 'theirs' and d.topic = 'direction'
       and me in (d.their_person, d.their_deputy) and d.since <= public.customer_day(c.time_zone) and coalesce(d.until >= public.customer_day(c.time_zone), true))));
end $$;

-- ---------- days off ----------
-- The same for every customer of a time zone, which stands for its country. One may fall on a weekend.
create table day_off (
  time_zone  text not null constraint day_off_time_zone check (char_length(time_zone) between 1 and 60),
  day        date not null constraint day_off_day check (isfinite(day)),
  name       text not null constraint day_off_name check (char_length(name) between 1 and 200),
  off_from   text constraint day_off_from check (off_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),       -- nobody works from here on. Empty: the whole day
  primary key (time_zone, day)
);
comment on table day_off is 'Days on which nobody works, by the customer''s time zone (0113). Belongs to no customer.';

alter table day_off enable row level security;
alter table day_off force row level security;
create policy day_off_app on day_off for all to hq_app using (not (select public.session_named())) with check (not (select public.session_named()));
create policy day_off_hub on day_off for select to hq_hub using ((select public.hub_customer()) is not null);
do $$ begin execute format('create policy day_off_owner on day_off for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user); end $$;
revoke all on day_off from public;
-- A wrong day is taken away and written again.
grant select, insert, delete on day_off to hq_app;
grant select on day_off to hq_hub;

-- Türkiye until the end of 2030. The fixed days are named by Law 2429. The two feasts move: the Diyanet's list of religious
-- days, read on 25 December 2026. Later years come in as rows.
insert into day_off (time_zone, day, name, off_from)
  select 'Europe/Istanbul', make_date(y, m, d), name, off_from
    from generate_series(2027, 2030) y, (values
      (1, 1, 'Yılbaşı', null),
      (4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı', null),
      (5, 1, 'Emek ve Dayanışma Günü', null),
      (5, 19, 'Atatürk''ü Anma, Gençlik ve Spor Bayramı', null),
      (7, 15, 'Demokrasi ve Millî Birlik Günü', null),
      (8, 30, 'Zafer Bayramı', null),
      (10, 28, 'Cumhuriyet Bayramı arifesi', '13:00'),
      (10, 29, 'Cumhuriyet Bayramı', null)) f (m, d, name, off_from);
-- The first day of each is the one before the feast, off from 13.00. Where a feast meets a day that is off already, that one stands.
insert into day_off (time_zone, day, name, off_from)
  select 'Europe/Istanbul', f.eve + n, f.name || case n when 0 then ' arifesi' else '' end, case n when 0 then '13:00' end
    from (values
      (date '2027-03-08', 3, 'Ramazan Bayramı'), ('2027-05-15', 4, 'Kurban Bayramı'),
      ('2028-02-25', 3, 'Ramazan Bayramı'), ('2028-05-04', 4, 'Kurban Bayramı'),
      ('2029-02-13', 3, 'Ramazan Bayramı'), ('2029-04-23', 4, 'Kurban Bayramı'),
      ('2030-02-03', 3, 'Ramazan Bayramı'), ('2030-04-12', 4, 'Kurban Bayramı')) f (eve, days, name),
    lateral generate_series(0, f.days) n
  on conflict (time_zone, day) do nothing;

-- 0110's. When an answer is due: so many working minutes later, Monday to Friday, without the days off, in the customer's
-- time zone. It ends for every input: a kind there is not, no moment, or one without an end is refused.
create or replace function hub_answer_due(p_customer uuid, p_kind text, p_from timestamptz) returns timestamptz language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  zone text := (select c.time_zone from public.customer c where c.id = p_customer);
  t timestamp;
  minutes_left numeric;
  opens time;
  closes time;
  closes_here time;
  start_at timestamp;
  minutes_here numeric;
begin
  if p_kind is null or p_kind not in ('ask', 'problem', 'complaint') or p_from is null or not isfinite(p_from) then
    raise exception 'an answer is due for a question, a problem or a complaint, some time after a moment' using errcode = '22023';
  end if;
  select case p_kind when 'ask' then s.ask_minutes when 'problem' then s.problem_minutes else s.complaint_minutes end, s.day_from::time, s.day_until::time
    into minutes_left, opens, closes from public.hub_settings s where s.customer_id = p_customer;
  if not found or zone is null then
    raise exception 'the hub of this customer has no settings' using errcode = '23514', constraint = 'hub_request_settings';
  end if;
  t := p_from at time zone zone;
  loop
    if extract(isodow from t) < 6 then
      -- A day off counts nothing, a half one until its hour.
      closes_here := coalesce((select least(closes, coalesce(o.off_from, '00:00')::time) from public.day_off o where o.time_zone = zone and o.day = t::date), closes);
      start_at := greatest(t, t::date + opens);
      minutes_here := extract(epoch from (t::date + closes_here) - start_at) / 60;
      if minutes_here >= minutes_left then
        return (start_at + minutes_left * interval '1 minute') at time zone zone;
      end if;
      minutes_left := minutes_left - greatest(minutes_here, 0);
    end if;
    t := t::date + 1;
  end loop;
end $$;

-- ---------- nothing tells whether another company exists ----------
-- 0108's and 0112's. They run before the row rules, as the owner. A sign-in that names another company, one there is or
-- none, hears the same word here and gets no further.
create function hub_own_company(p_customer uuid) returns void language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if public.session_named() and p_customer is distinct from public.hub_customer() then
    raise exception 'a customer writes into its own hub only' using errcode = '42501';
  end if;
end $$;

create or replace function hub_number() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform public.hub_own_company(new.customer_id);
  perform set_config('hq.all_brains', 'on', true);
  insert into public.hub_count as c (customer_id, kind, last) values (new.customer_id, tg_argv[0], 1)
    on conflict (customer_id, kind) do update set last = c.last + 1
    returning c.last into new.no;
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;

create or replace function hub_upload_rules() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform public.hub_own_company(new.customer_id);
  perform set_config('hq.all_brains', 'on', true);
  -- What another transaction is using or deleting right now is left to it.
  delete from public.hub_upload where id in
    (select u.id from public.hub_upload u where u.at < clock_timestamp() - interval '1 day' for update skip locked);
  if public.session_named() then
    new.session_id := public.named_session();
    new.at := clock_timestamp();
  end if;
  if new.meeting_id is not null
     and (select m.state from public.hub_meeting m where m.customer_id = new.customer_id and m.id = new.meeting_id) is distinct from 'planned' then
    raise exception 'the meeting is over' using errcode = '23514', constraint = 'hub_meeting_over';
  end if;
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;

-- ---------- files ----------
-- A place in the store has no way up and no empty step, so what starts with a company's id lies in that company's folder.
alter table hub_file add constraint hub_file_storage_key_steps check (storage_key !~ '(^|/)\.{0,2}(/|$)');

-- How many files the person signed in announced or sent within the last hour, from all their sign-ins. The row rules show a
-- sign-in its own announcements only, so this counts as the owner and says nothing but the number.
create function hub_files_lately() returns int language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  c uuid := public.hub_customer();
  me uuid := public.hub_person();
  before text := coalesce(current_setting('hq.all_brains', true), '');
  n int;
begin
  perform set_config('hq.all_brains', 'on', true);
  select (select count(*) from public.hub_upload u join public.session s on s.id = u.session_id
           where u.customer_id = c and s.person_id = public.member_person() and u.at > now() - interval '1 hour')
       + (select count(*) from public.hub_file f where f.customer_id = c and f.who = 'theirs:' || me and f.at > now() - interval '1 hour') into n;
  perform set_config('hq.all_brains', before, true);
  return n;
end $$;

revoke execute on function hub_own_company(uuid), hub_files_lately() from public;
grant execute on function hub_files_lately() to hq_hub;
