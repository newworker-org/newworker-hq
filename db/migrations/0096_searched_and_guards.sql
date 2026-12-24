set local hq.all_brains = 'on';
-- 0096 (engine, group 1's repairs, 24 Dec 2026): the words a researcher searched for, kept with the claim they led to. The pages it
-- opened were kept already ("looked_at"); an unknown, and a thing that is not there, are only worth as much as the search
-- behind them, and another person can now repeat it. Any claim may carry them, and none must.
-- They can hold a person's name, so an erase reaches them: the erase right may empty them, and an erased claim has none.
-- (No row of a sealed table changes here. The first line is there because the file names one.)

alter table case_claim add column searched jsonb constraint case_claim_searched check (
  jsonb_typeof(searched) = 'array' and jsonb_array_length(searched) between 1 and 20
  and not jsonb_path_exists(searched, '$[*] ? (@.type() != "string" || !(@ like_regex "^.{1,200}$" flag "s") || !(@ like_regex "[^[:space:]]"))'));

-- An erased claim keeps its row and none of its words: 0093's rule, with the new column in it.
alter table case_claim drop constraint case_claim_whole;
alter table case_claim add constraint case_claim_whole check (
  case when erased_at is not null then
         text is null and value is null and quote is null and basis is null and looked_at is null and searched is null
         and source_address is null and source_title is null and about_person is not null
       when text is null then false
       when mark = 'guess' then basis is not null and quote is null and source_address is null
       when mark = 'unknown' then looked_at is not null and value is null and quote is null and source_address is null
       when absent then looked_at is not null and read_at is not null and quote is null and source_address is null
         and not jsonb_path_exists(looked_at, '$[*] ? (@.opened != "content")')     -- "could not look" is never "not there"
       when who like 'agent:%' or who like 'rule:%' then
         source_address is not null and source_title is not null and quote is not null and read_at is not null
       else true end);                                          -- a person's own answer: the person is the source

grant update (searched) on case_claim to hq_maint;
