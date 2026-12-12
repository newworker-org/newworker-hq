-- 0072 (plan 6, task S4.1b): the danger acts' cards on Bugün and in the bar's count.
--
-- queue_item.kind   gains `danger`: a request on a customer's Brain that waits for a second founder. Payload
--             { request_id, action, asked_by }. The access service writes it with the request and closes it when the
--             request runs (done) or is cancelled (dismissed). It takes no decision of its own: Onayla and Reddet are
--             the danger routes' (api.md, "The danger request").
--           gains `danger_day`: a Brain marked for deletion reached its day; the erase may run now. Payload { day }.
--             The worker loop's upkeep writes it; a person marks it seen (dismiss). Stopping the wait dismisses it.
-- queue_danger_once      one card per request.
-- queue_danger_day_once  one day card per Brain and day.
-- queue_danger_open      the open danger cards, for the waiting count (a person's own are not counted for them).
-- Requests already waiting get their cards at the end of the file.
--
-- No row of a sealed table changes here: queue_item is not sealed. The kind list names the word of a sealed table
-- (answer), so the file says so first, as 0049 and 0060 do.
set local hq.all_brains = 'on';

alter table queue_item drop constraint queue_item_kind_check;
alter table queue_item add constraint queue_item_kind_check check (kind in
  ('clash', 'score', 'promise', 'approve', 'sort', 'proposal', 'correction', 'answer', 'spend', 'match', 'question',
   'allowance', 'danger', 'danger_day'));

create unique index queue_danger_once on queue_item ((payload->>'request_id')) where kind = 'danger';
create unique index queue_danger_day_once on queue_item (brain_id, (payload->>'day')) where kind = 'danger_day';

-- The open danger cards, few, read by the waiting count: a person's own requests are shown to them, not counted.
create index queue_danger_open on queue_item (brain_id) where kind = 'danger' and state = 'open';

-- A request already waiting for a second founder gets its card now, as a new one does.
insert into queue_item (brain_id, kind, title, payload, created_at)
select d.brain_id, 'danger', 'Tehlikeli adım onay bekliyor',
       jsonb_build_object('request_id', d.id::text, 'action', d.action, 'asked_by', d.asked_by::text), d.created_at
  from danger_request d
 where d.cancelled_by is null and d.snapshot_key is null
on conflict ((payload->>'request_id')) where kind = 'danger' do nothing;
