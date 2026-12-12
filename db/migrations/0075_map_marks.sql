set local hq.all_brains = 'on';
-- 0075 (plan 1, task R4.3; contract list 1, lines 4 and 5, approved by Muhammed on 10 Dec 2026, 1:02 PM; rulings R1,
-- R3 and R5 of page 1): what the Map draws of each fact.
--
--   claim.count        how many people a fact counts ("50 çalışan" is 50), never who. Empty: the fact counts no one.
--                      The Map draws a count as that many hollow squares, up to the Brain's squares_max, and above it
--                      one mark with the number. A name never goes in a count.
--   thing.listed       a thing read from a public list (an office, a project) by code: drawn and counted apart from a
--                      thing that checked facts are about (R5). False for every thing today.
--   brain.squares_max  the most squares one count draws on this Brain's Map, 1 to 60 (60 unless set).
--
-- The kind and trust of each fact were already on the row (0001, 0006); the Map read now sends them (list 1, line 4).
-- No row changes here: the new columns start empty, false and 60. The file names sealed tables, so it names every
-- Brain for its own transaction, as the runner asks.

alter table claim add column count integer constraint claim_count check (count between 1 and 10000000);
alter table thing add column listed boolean not null default false;
alter table brain add column squares_max smallint not null default 60
  constraint brain_squares_max check (squares_max between 1 and 60);
grant update (squares_max) on brain to hq_app;
