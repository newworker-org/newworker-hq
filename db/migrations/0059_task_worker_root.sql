-- 0059 (contract list 7, line 10; Muhammed's yes of 11 Dec 2026): one index for a team's jobs.
--
-- task_worker_root  the first tasks of jobs (parent_id is null) by worker, newest first. It keys the reads that go
--             by the worker of a job's first task: one team's jobs in one Brain (GET brains/:slug/teams/:key/jobs),
--             a team's last job (last_job_at of GET brains/:slug/teams), and one team's jobs across every Brain
--             (GET teams/:key/jobs). `task` is not sealed, so no hq.all_brains line.

create index task_worker_root on task (worker, created_at desc) where parent_id is null;
