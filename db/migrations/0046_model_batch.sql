set local hq.all_brains = 'on';
-- 0046 (contract list 4, CA4, Muhammed's yes of 10 Dec 2026): the batch lane for big drops.
--
-- A drop of more files than a setting sends its Reader calls through the provider's batch door, at half price.
-- A batch is out for up to 24 hours. So:
--   model_batch    one row for each request sent by batch, written before it is sent. A runner that starts again
--                  finds it, so a request is never sent twice and never paid twice. The row holds ids, a hash and
--                  money only: no Brain text, no Brain id (its task has one). It is not a knowledge table.
--   model_price    batch_percent: what the batch door charges, as a share of the row's prices (50 = half). Empty:
--                  the model has no batch price, and its calls go the normal way.
--
-- The row's id is the call's id: the step's call_id and the request's custom_id at the provider (a uuid fits the
-- provider's ^[a-zA-Z0-9_-]{1,64}$). Its hold stays in task.held_usd, as for every call (events.md, Money rule 3);
-- hold_usd and swept_up_to say how much to take back when its step is written, and whether the sweep took it.
--
-- States: gathering (held, waiting in memory to be sent), sending (in a send whose answer has not come), open (the
-- provider has it), then one end: succeeded, errored, expired, canceled (the provider's result types),
-- maybe_billed (the send's answer was lost, or the provider gave no result for it), not_sent (never left).
-- The step of a row is written in the same piece of work that moves it to its end, so it is written once.
--
-- Only the access service reads and writes it. The record service and a share link get nothing. Nothing deletes a row.

alter table model_price add column batch_percent numeric
  check (batch_percent is null or (batch_percent > 0 and batch_percent <= 100));

create table model_batch (
  id                 uuid primary key,
  task_id            uuid not null references task (id),
  target             text not null check (length(target) between 1 and 500),
  model              text not null check (model <> ''),
  worker_version     int,
  hold_usd           numeric not null check (hold_usd >= 0),
  swept_up_to        bigint not null check (swept_up_to >= 0),
  request_sha256     text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  batch_key          uuid,
  provider_batch_id  text check (provider_batch_id is null or provider_batch_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  state              text not null default 'gathering' check (state in
                       ('gathering', 'sending', 'open', 'succeeded', 'errored', 'expired', 'canceled',
                        'maybe_billed', 'not_sent')),
  told_at            timestamptz,
  created_at         timestamptz not null default now(),
  sending_at         timestamptz,
  sent_at            timestamptz,
  checked_at         timestamptz,
  ended_at           timestamptz,
  -- A request gathering has no send's key yet; one in a send has it and the time the send began; one the provider
  -- has, its batch id and the time it was sent; an ended one its end time. coalesce: a null in a check passes it, so a missing field fails it.
  constraint model_batch_shape check (
    coalesce((state = 'gathering') <= (batch_key is null), false)
    and coalesce((state in ('sending', 'open')) <= (batch_key is not null and sending_at is not null), false)
    and coalesce((state in ('open', 'succeeded', 'errored', 'expired', 'canceled')) <= (provider_batch_id is not null and sent_at is not null), false)
    and coalesce((state in ('gathering', 'sending', 'open')) = (ended_at is null), false)
    and coalesce(told_at is null or state not in ('gathering', 'sending', 'open'), false))
);

-- The latest request of a task's target.
create index model_batch_task on model_batch (task_id, target, created_at desc);
-- The guard against a second send, in the database: a task's target has at most one request out. A second runner's
-- request for it is refused here (23505), before it can leave.
create unique index model_batch_one_out on model_batch (task_id, target) where state in ('gathering', 'sending', 'open');
-- The requests still out: the sweep and the lane's look at the provider.
create index model_batch_out on model_batch (provider_batch_id, created_at) where state in ('gathering', 'sending', 'open');

grant select, insert, update on model_batch to hq_app;
