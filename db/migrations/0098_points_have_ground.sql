set local hq.all_brains = 'on';
-- 0098 (engine, the second check of group 1, 25 Dec 2026): no points without a claim behind them.
--
-- Code never gave points to an answer without a sourced claim, but the database would have taken one. Now it looks too, at
-- the end of the transaction, when the claims of a score are in: an answer to a signal counts only with a claim behind it
-- that has a source. That holds for a "none" as well, because it takes points away that were still open. "Unknown" needs none.
-- (No row of a sealed table changes here. The first line is there because the file names some.)

create function case_score_has_ground() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.kind = 'signal' and new.answer <> 'unknown'
     and not exists (select from public.case_score_claim s join public.case_claim c on c.id = s.claim_id
                      where s.score_id = new.score_id and s.kind = new.kind and s.key = new.key and c.mark = 'sourced') then
    raise exception 'the score''s signal "%" counts without a sourced claim behind it', new.key using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger has_ground after insert on case_score_answer deferrable initially deferred
  for each row execute function case_score_has_ground();
revoke execute on function case_score_has_ground() from public;
