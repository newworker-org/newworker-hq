set local hq.all_brains = 'on';
-- 0074 (contract list 1, line 15; plan 6, thread S3, task S3.2 "Uygula" and "Geri al"): what an applied re-sort keeps.
--
--   applied_at  when the set was applied. Geri al is taken for 30 days after it (the access service holds the days).
--   undone_at   when it was undone.
--   undo        what an undo needs that the facts no longer hold: { definitions: { <letter>: own definition before,
--               null for the kind's }, room: [ the facts whose room mark the apply took off ] }.
--
-- An applied or undone set has applied_at and undo; only an undone one has undone_at. The access service may write
-- these three, in the Brain it named (0073's rules). No row of a sealed table changes here: resection holds no rows
-- that need it, but the file names a sealed table, so the first line is there.

alter table resection
  add column applied_at timestamptz,
  add column undone_at  timestamptz,
  add column undo       jsonb constraint resection_undo check (jsonb_typeof(undo) = 'object'),
  add constraint resection_applied check ((state in ('applied', 'undone')) = (applied_at is not null and undo is not null)),
  add constraint resection_undone check ((state = 'undone') = (undone_at is not null));

grant update (applied_at, undone_at, undo) on resection to hq_app;
