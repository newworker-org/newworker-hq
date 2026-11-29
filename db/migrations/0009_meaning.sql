-- 0009: the meaning of a fact and of a passage, kept beside its words.
--
-- Why: the measure says the widest hole is wording (reports/batch-12.md). Search by meaning finds a fact the
-- question does not share words with. It runs beside the word search and is mixed with it by rank; it never
-- replaces it. The numbers come from BGE-M3, on our own machine (config/models.yaml).
--
-- What it holds: `meaning` is 1,024 numbers (pgvector) or null. Null means "no meaning yet": the row is found by
-- its words alone. The meaning lives on the row, so the row rules that cover the row cover it: a Brain never
-- reads or writes another Brain's meaning. A share link reads claims and passages by column lists (0002, 0006),
-- and `meaning` is in none of them. The record service holds a whole-table grant on `passage` (it may write a
-- passage's meaning in its own Brain, as it may already change the passage's text); it reads no claim.
--
-- No index. An approximate index would collect its nearest rows from every Brain and only then drop the rows
-- outside the asker's view, so the asker could get far fewer than asked for (measured: 1 of 100). The search
-- orders by distance inside the view instead (docs/contracts/data.md).
--
-- A changed text must not keep the old meaning: when `body` or `quote` changes and the same statement does not
-- bring a new meaning, the meaning is cleared. `pnpm meaning:fill` fills the empty ones again.
--
-- The extension: pgvector is not a trusted extension, so the plain owner cannot create it. The server's own
-- account makes it once per database, and in template1 so that every new database has it (scripts/db-local.sh,
-- infra/db-init.sql). `if not exists` makes this line pass when it is there. On Neon the owner can create it.
-- Adding a column that may be null and has no default does not rewrite the table.
set local hq.all_brains = 'on';

create extension if not exists vector;

alter table claim   add column meaning vector(1024);
alter table passage add column meaning vector(1024);

create function meaning_stale() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  new.meaning := null;
  return new;
end $$;

create trigger claim_meaning_stale before update of body, quote on claim
  for each row
  when (new.meaning is not distinct from old.meaning
        and (old.body is distinct from new.body or old.quote is distinct from new.quote))
  execute function meaning_stale();

create trigger passage_meaning_stale before update of body on passage
  for each row
  when (new.meaning is not distinct from old.meaning and old.body is distinct from new.body)
  execute function meaning_stale();
