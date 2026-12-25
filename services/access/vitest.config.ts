import { defineConfig } from "vitest/config";

// The database tests share one scratch database and run side by side (pnpm with-db, and
// scripts/check-db.ts for "pnpm check"). A file runs in a database of its own instead
// (test/db/own-database.ts), still beside the others, when what it does or checks spans every
// Brain, so that its result would depend on what other files wrote at the same moment:
//   - it changes rows every other file reads: the month's cap in budget, model_route, model_price
//     (model.test.ts and the model-*.test.ts files split out of it, meaning.test.ts);
//   - it asserts sums or sweeps over every task: the month's money, the holds (model.test.ts);
//   - it runs the loop's rounds, through tick() without { rounds: false } or a round itself: they
//     read every Brain, and the owner round once took 30 s over the records other files left.
// A new file that does any of these joins this list.
//
// The default limit of 5 s is for tests that do no database work. A database test that took more
// than a third of it in a whole run of test/db/ carries its own limit, about three times its
// slowest run there (rounded up to 10 s or 15 s), so a loaded machine does not fail it.
export const OWN_DATABASE = [
  // Task G7E: the wake timer's question reads every task, and a test sets every open task done.
  "test/db/wake-due.test.ts",
  // pnpm proof opens a run, and the open run is the whole database's.
  "test/db/proof.test.ts",
  // The hub's two invented customers bring people of ours and guides that every other file would see.
  "test/db/hub-samples.test.ts",
  // It reads the same two customers by their names, and the other file erases and loads them.
  "test/db/hub-reads.test.ts",
  "test/db/hub-ours-reads.test.ts",
  "test/db/hub-ours-drafts.test.ts",
  // The demo's agency, which stands on the same two customers, and takes its runs from the one queue there is.
  "test/db/work-acts.test.ts",
  "test/db/work-reads.test.ts",
  // F5.1: the upload rates sum every Brain's files of the last 30 days.
  "test/db/upload-rates.test.ts",
  // S4.1b (0072): the day round writes a card for every Brain marked for deletion whose day came.
  "test/db/danger-cards.test.ts",
  // W1: the wipe to day 0 deletes every Brain.
  "test/db/wipe.test.ts",
  "test/db/model.test.ts",
  // The total of a copy counts every step there is.
  "test/db/total-cap.test.ts",
  // The small paid try takes any run there is, and turns the switch of all runs.
  "test/db/orders-try.test.ts",
  // Split out of model.test.ts (task 3.3), for the same reasons.
  "test/db/model-loop.test.ts",
  "test/db/model-reader.test.ts",
  "test/db/model-reader-speed.test.ts",
  "test/db/model-sorter.test.ts",
  "test/db/model-duzeltici.test.ts",
  // CA4: the batch door, with its own route, price and cap.
  "test/db/model-batch.test.ts",
  "test/db/close.test.ts",
  "test/db/hold-level3.test.ts",
  // F5.7 review: a guest's question run by the Answerer; it raises the month's cap and runs model calls.
  "test/db/guest-answerer.test.ts",
  "test/db/file-level.test.ts",
  "test/db/meaning.test.ts",
  "test/db/changes.test.ts",
  "test/db/file-actions.test.ts",
  "test/db/loop-upkeep.test.ts",
  "test/db/loop-wait.test.ts",
  // A1.3: Duraklat per team per Brain; the house check and the loop's paused notes read every pause.
  "test/db/team-pause.test.ts",
  // A1.1: the life of a job, with its own route, price and the month's cap.
  "test/db/job-life.test.ts",
  // 0099: the list of sites is one for all teams, and every claim that comes in is held against it.
  "test/db/customer-sites.test.ts",
  // 0100: which brand opened a site first is asked across all teams, and the 14 days of a page's words are counted for all.
  "test/db/customer-pages.test.ts",
  // A talk of such a run, for the same reason, and with a list of sites of its own.
  "test/db/customer-talk.test.ts",
  "test/db/customer-run.test.ts",
  "test/db/customer-runner.test.ts",
  // 0101: a customer's run spends inside HQ's month and total, which this file owns, and any run there is may be taken.
  "test/db/customer-runs.test.ts",
  "test/db/match.test.ts",
  "test/db/phases.test.ts",
  "test/db/reports.test.ts",
  "test/db/review.test.ts",
  "test/db/scope-report.test.ts",
  "test/db/types.test.ts",
  "test/db/workers-switch.test.ts",
  // Task 3.3: it counts the open tasks and the open items of a worker of its own, but its tasks belong to no Brain,
  // and in the shared database another file's work on every task or item once moved one of its five waiting tasks
  // (CI, PR 243: working 46 against 45, waiting for a person 4 against 5).
  "test/db/teams.test.ts",
  // The oldest running task, the oldest queued one and the counts of the last hour are the whole database's: in the
  // shared one another file's older running task stood first and "the lease ran out" was false (CI, 11 Dec).
  "test/db/loop-status.test.ts",
  // SF2 (the unsteady tests left by FLAKE2). research-plan-read raises the budget row run:light, so a start in another
  // file met "budget_reached" (429), and its own start reads the month's shared sum. identity expects the month's search
  // spend and got 0: the house month cap counts holds other files leave open (likely cause, not proven). The two
  // contract-list7 files read whole replies: another file's text once showed "0.25" in since's, and suggestions' reads
  // depend on the Brains and allowances around them.
  "test/db/research-plan-read.test.ts",
  "test/db/identity.test.ts",
  "test/db/contract-list7-since.test.ts",
  "test/db/contract-list7-suggestions.test.ts",
];

// A file whose assertions are wall-clock budgets on heavy work runs alone instead: after every other file of the
// run has finished (sequence.groupOrder 1), one file at a time, in a database of its own (test/db/own-database.ts).
// Beside the other files its time measured the machine, not the code: the decide of a group of 3,000 waited for no
// lock, it waited for the processor (1.6 to 1.9 s alone, 3.0 to 4.1 s beside the whole suite on four cores, against
// a budget of 3 s). And in the shared database, after the other files, it measured what they left: the 100th page of
// every Brain's list sums the open count Brain by Brain, 5 ms over its own 3 Brains and 150 ms over the 319 the
// other files leave (Dec 2026). A budget that keeps three times its measure with the whole suite beside it may stay
// where it is. A file joins this list when its measure under load comes within half of its budget, and holds only
// what needs the quiet.
export const ALONE = [
  "test/db/queue-scale.test.ts",
  "test/db/share-scale.test.ts",
  "test/db/scope-report-scale.test.ts",
  "test/db/close-scale.test.ts",
  // T6: 100,000 and 110,000 planted due tasks; beside each other the take walked the other's plants past its 20 ms,
  // and the long delete of their clean-up held back the concurrent index build of meaning-index-script.test.ts.
  "test/db/loop-paused.test.ts",
  "test/db/loop-archive.test.ts",
  "test/db/archive-scale.test.ts",
  // A thousand cases with 28,000 findings, and a budget of 300 ms for a page of them.
  "test/db/work-scale.test.ts",
  "test/db/workers-switch-time.test.ts",
];

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "shared",
          include: ["test/**/*.test.ts", ...[...OWN_DATABASE, ...ALONE].map((f) => `!${f}`)],
        },
      },
      {
        extends: true,
        test: {
          name: "own-database",
          include: OWN_DATABASE,
          setupFiles: ["test/db/own-database.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "alone",
          include: ALONE,
          setupFiles: ["test/db/own-database.ts"],
          fileParallelism: false,
          maxWorkers: 1,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
