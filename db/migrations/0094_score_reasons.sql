set local hq.all_brains = 'on';
-- 0094 (engine, group 1's repairs, 24 Dec 2026): two more reasons why an answer does not count. "replaced": a later claim took
-- the place of one it stands on, so the fact it was given for is no longer what we believe. "not_yet": the event is still ahead,
-- so nothing has happened. Both leave the points open until the signal is answered again.
-- (No row of a sealed table changes here. The first line is there because the file names one.)

alter table case_score_answer drop constraint case_score_answer_held_back;
alter table case_score_answer add constraint case_score_answer_held_back
  check (held_back in ('no_claim', 'guess', 'failed_check', 'cannot_open', 'too_old', 'replaced', 'not_yet'));
