-- 0060 (contract list 7, line 14; Muhammed's yes of 11 Dec 2026): a Bekleyen item when a Brain's month spend passes
-- 80% or 100% of its allowance.
--
-- queue_item.kind   gains `allowance`: payload { level: 80 or 100, month: the month's first day }. The access service
--             writes it where a step's cost is recorded; a person marks it seen (dismiss). No dollars in it.
-- queue_allowance_once   one item per Brain, month and level, so two steps that land at once write one.
--
-- No row of a sealed table changes here: queue_item is not sealed. The kind list names the word of a sealed table
-- (answer), so the file says so first, as 0049 does.
set local hq.all_brains = 'on';

alter table queue_item drop constraint queue_item_kind_check;
alter table queue_item add constraint queue_item_kind_check check (kind in
  ('clash', 'score', 'promise', 'approve', 'sort', 'proposal', 'correction', 'answer', 'spend', 'match', 'question',
   'allowance'));

create unique index queue_allowance_once on queue_item ((payload->>'month'), (payload->>'level'), brain_id)
  where kind = 'allowance';
