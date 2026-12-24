set local hq.all_brains = 'on';
-- 0095 (engine, group 1's repairs, 24 Dec 2026): two things a file says and the database did not keep.
-- "ended_at": when the work was done. "at" is the moment its file came in, and that can be hours later.
-- "profile_lines": the lines of the customer's profile a line of the writer rests on, by key. The version holds their words.
-- (No row of a sealed table changes here. The first line is there because the file names one.)

alter table customer_log add column ended_at timestamptz
  constraint customer_log_ended_at check (ended_at is null or act = 'handed_in');
grant insert (ended_at) on customer_log to hq_app, hq_maint;

alter table case_claim add column profile_lines text[]
  constraint case_claim_profile_lines check (
    profile_lines is null or (mark = 'guess' and array_to_string(profile_lines, ',', '') ~ '^[a-z][a-z0-9_-]{0,59}(,[a-z][a-z0-9_-]{0,59})*$'));
