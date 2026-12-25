set local hq.all_brains = 'on';
-- 0107 (engine, group 2, 25 Dec 2026): one more reason why an answer does not count (docs/contracts/customer-files.md, "The
-- score"). "fell_with": it holds only while another question stays open, and somebody answered that one with no, about the same
-- event. An event is worth a call while no film for it is out. Its points stay open until an agent answers again.
-- (No row of a sealed table changes here. The first line is there because the file names one.)
alter table case_score_answer drop constraint case_score_answer_held_back;
alter table case_score_answer add constraint case_score_answer_held_back
  check (held_back in ('no_claim', 'guess', 'failed_check', 'cannot_open', 'too_old', 'replaced', 'not_yet', 'fell_with'));
