set local hq.all_brains = 'on';
-- 0078 (contract line F3.4, esad's yes of 13 Dec 2026, 2:32 PM): a drop counts the links it made.
--
-- Why: Ekle's Sonuç, the strip's finished card and İşler's rows say "7 yeni bağ kuruldu". A link is a claim of kind
-- `relation`. Nothing counted them per batch, and counting them on every read grows with the drop.
--
-- What changes: one new batch key, `links:live`: the live claims of kind `relation` whose record is in the batch.
-- It is one more line of tally_claim_keys, the one function that says what a claim counts under. Every trigger on
-- claim (added, erased, changed) and on record (a file that moves to another batch takes its facts' batch keys) and
-- the recount tally_counts (so the drift checks and tally_rebuild) call that function, so all of them keep the new
-- key with no other change. The function keeps the form 0028 gave it: plain SQL, immutable, no search path of its
-- own (so it is inlined), built-in operators only (probes p75 and p477).
--
-- Then every Brain is refilled once from its rows, as the owner does after a restore (data.md, "Counts kept as work
-- lands"). This changes rows of tally and tally_delta, sealed tables, so the file starts with hq.all_brains on.

create or replace function tally_claim_keys(c_state text, c_trust text, c_kind text, c_area text, c_change text,
                                            c_in_batch boolean, c_type text)
  returns table (key text, in_batch boolean) language sql immutable parallel safe as $$
  select 'facts:live', false where c_state = 'live'
  union all select 'facts:checked', false where c_state = 'live' and c_trust in ('checked', 'confirmed')
  union all select 'facts:confirmed', false where c_state = 'live' and c_trust = 'confirmed'
  union all select 'facts:proposed', false where c_state = 'proposed'
  union all select 'gaps:live', false where c_state = 'live' and c_kind = 'gap'
  union all select 'area:' || c_area, false where c_state = 'live'
  union all select 'group:' || c_type || ':facts', false where c_state = 'live' and c_type is not null
  union all select 'facts', true where c_in_batch
  union all select 'facts:live', true where c_in_batch and c_state = 'live'
  union all select 'facts:proposed', true where c_in_batch and c_state = 'proposed'
  union all select 'links:live', true where c_in_batch and c_state = 'live' and c_kind = 'relation'
  union all select 'change:' || c_change, true where c_in_batch and c_change is not null
  union all select 'area:' || c_area, true where c_in_batch and c_state = 'live'
$$;

-- The refill: every Brain's counts from its rows, now with links:live.
select public.tally_rebuild(b.id) from public.brain b;
