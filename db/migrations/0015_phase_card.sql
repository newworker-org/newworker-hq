-- 0015: a company's phase, and its company card (page 5a, task 1; "contracts yes" of 4 Dec 2026, 12:08 PM).
--
-- What it adds to `brain`, which is not a knowledge table and holds no rows of one:
--   1. phase: where the company stands with us, P0 to P5. Screen words: P0 Bulundu, P1 Görüşüldü, P2 Açıldı,
--      P3 Yükleniyor, P4 Sınanıyor, P5 Çalışıyor. A public Brain is P0 or P1; a customer's Brain is P2 to P5.
--      Our own Brain has none: a check says so. Filled once from the old `state`:
--        target P0, prospect P1, customer P3, sector P0, ours null, archived null.
--      An archived Brain gets null: the state it had before it was archived is not kept anywhere.
--      `state` stays as it is. Nothing reads phase in place of it yet.
--   2. card: the company card of research standard section 7, as one JSON object. Its shape is
--      `CompanyCard` in packages/contracts/src/api.ts; the access service checks it when it reads it.
--      The database only checks that it is an object.
--
-- The access service may change both (hq_app). The record service and a share link read neither.
-- No sealed table is named here, so the file needs no "hq.all_brains" line.

alter table brain add column phase text check (phase in ('P0', 'P1', 'P2', 'P3', 'P4', 'P5'));
alter table brain add column card jsonb check (card is null or jsonb_typeof(card) = 'object');

update brain set phase = case state
    when 'target'   then 'P0'
    when 'prospect' then 'P1'
    when 'customer' then 'P3'
    when 'sector'   then 'P0'
  end
 where kind <> 'own';

alter table brain add constraint brain_own_has_no_phase check (kind <> 'own' or phase is null);

grant update (phase, card) on brain to hq_app;
