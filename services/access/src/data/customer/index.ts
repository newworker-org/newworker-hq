// A customer, its team and its cases: every piece of work on them, one transaction each. The rest of the service never
// writes SQL for these tables. The commands (src/cli/customer.ts) call this today, the runs of group 2 will.

import type { ChecksFile, ClaimsFile, CustomerFile, ReadingFile } from "../../customer/forms.js";
import type { Doors } from "../../pages/doors.js";
import type { Icon as NewLogo } from "../../pages/icon.js";
import type { Clock, DbPool } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import * as cases from "./case.js";
import { load, loadTeam, type NewVersion } from "./customer.js";
import { hasLogo, keepLogo } from "./logo.js";
import { names, type Shelf, shelf } from "./look.js";
import {
  firstOn,
  keepPage,
  linesOf,
  linkWords,
  type ReadPage,
  shutFor,
  sitesToRead,
  wordsOf,
} from "./pages.js";
import { keepPlaces, openPlaces } from "./places.js";
import { addReading } from "./reading.js";
import { door, runCase } from "./run-case.js";
import { atGate } from "./run-gate.js";
import { runShown, runsOf } from "./run-look.js";
import { type RunCaller, runMoney } from "./run-money.js";
import * as runs from "./runs.js";
import { keepTerms, loadSites, type NewSites, type NewTerms, TERMS_READER } from "./sites.js";
import {
  type CustomerTx,
  customerWith,
  everyCustomer,
  idOfShort,
  inCustomer,
  Refused,
} from "./tx.js";
import { type AgainstFile, addAgainst, addIdeas, type IdeasFile } from "./views.js";
import { writeOut } from "./written.js";

export type { After, Stands } from "./case.js";
export type { RunCase, RunClaim } from "./run-case.js";
export type {
  NewRun,
  RunEnd,
  RunHeld,
  RunPart,
  RunPlan,
  RunSetup,
  RunStands,
  RunStep,
  StepSaid,
  TakenRun,
} from "./runs.js";
export { Refused } from "./tx.js";

/** A day in a time zone, written 2026-12-25. */
const dayIn = (timeZone: string, at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(at);

export function customers(pool: DbPool, clock: Clock) {
  /** The customer's own day: a step due "today" is due on their calendar, and freshness is counted on it. */
  const today = async (tx: CustomerTx) => {
    const rows = await tx.query<{ zone: string }>("select time_zone as zone from customer");
    return dayIn(rows[0]?.zone ?? "UTC", clock.now());
  };
  const inCase = async <T>(
    caseId: string,
    who: string | null,
    run: (tx: CustomerTx, day: string) => Promise<T>,
  ) =>
    inCustomer(pool, await customerWith(pool, "case", caseId), who, async (tx) =>
      run(tx, await today(tx)),
    );

  /** For the runner that holds a run: it knows whose it is. */
  const inRun = <T>(run: runs.RunHeld, who: string, work: (tx: CustomerTx) => Promise<T>) =>
    inCustomer(pool, run.customerId, who, work);
  const RUNNER = "rule:runner";
  /** What a runner that no longer has its run is told: nothing was written. */
  const orNotMine = (cause: unknown): false => {
    if (cause instanceof Refused && cause.lines[0] === runs.NOT_MINE) return false;
    throw cause;
  };

  return {
    idOfShort: (short: string) => idOfShort(pool, short),
    /** Puts in a customer, or brings it to what the file says. "changed" counts the rows it wrote. */
    load: (file: CustomerFile, who: string) =>
      load(pool, file, who, dayIn(file.time_zone, clock.now())),
    /** Saves a team's settings as the product's next version. The same content twice is one version. */
    loadTeam: async (v: NewVersion) =>
      loadTeam(pool, await customerWith(pool, "product", v.productId), v),
    /** Saves the list of sites whose terms somebody read. One for every customer. The same content twice is one list. */
    loadSites: (l: NewSites) => loadSites(pool, l),
    /** Which sites a case may open, and the list of sites that stands (docs/page-reader.md). */
    doors: async (caseId: string, termsDays?: number) =>
      ({
        ...(await inCase(caseId, null, (tx) => linesOf(tx, caseId, termsDays))),
        first: (host: string) => firstOn(pool, caseId, host),
      }) satisfies Doors,
    /** Sites that wait for somebody to read their terms: each was opened for one brand. */
    sitesToRead: () => sitesToRead(pool),
    /** Keeps what the reader said of a page. Its id, or null for what was no address. */
    keepPage: (p: ReadPage) => inCase(p.caseId, p.who, (tx) => keepPage(tx, p)),
    openCase: async (c: cases.NewCase) =>
      inCustomer(pool, await customerWith(pool, "product", c.productId), c.who, async (tx) =>
        cases.openCase(tx, c, await today(tx)),
      ),
    /** A researcher's file: claims, answers, then the score and where it leads. All of it, or nothing. */
    addClaims: (h: cases.HandIn<ClaimsFile>) =>
      inCase(h.caseId, `agent:${h.file.by.agent}`, (tx, day) => cases.addClaims(tx, h, day)),
    /** A checker's file. The score is made again from what still stands. */
    addChecks: (h: cases.HandIn<ChecksFile>) =>
      inCase(h.caseId, `agent:${h.file.by.agent}`, (tx, day) => cases.addChecks(tx, h, day)),
    /** A writer's file: what the claims that stand mean for the customer. The score stays as it is. */
    addReading: (h: cases.HandIn<ReadingFile>) =>
      inCase(h.caseId, `agent:${h.file.by.agent}`, (tx, day) => addReading(tx, h, day)),
    /** A person's answer to a signal's question or a stop rule. */
    answer: (a: cases.PersonsAnswer) =>
      inCase(a.caseId, a.who, (tx, day) => cases.answer(tx, a, day)),
    move: (m: cases.ByHand) => inCase(m.caseId, m.who, (tx, day) => cases.move(tx, m, day)),
    /** Back into the hands of the team, by the way its file has for that. */
    backToWork: (caseId: string, who: string) =>
      inCase(caseId, who, (tx, day) => cases.backToWork(tx, caseId, who, day)),
    /** A closed case goes back to work: a person's own step, with their reason. */
    openAgain: (caseId: string, who: string, reason: string | undefined) =>
      inCase(caseId, who, (tx, day) => cases.openAgain(tx, { caseId, who, reason }, day)),
    /** Every customer with its products and cases, each read under its own seal. */
    shelves: async () => {
      const all: Shelf[] = [];
      for (const id of await everyCustomer(pool)) all.push(await inCustomer(pool, id, null, shelf));
      return all;
    },
    /** A case as its page needs it: the whole of it, and the names of the people in it. */
    toLookAt: (caseId: string) =>
      inCase(caseId, null, async (tx) => ({
        names: { ...(await names(tx, caseId)), sites: await shutFor(tx, caseId) },
        runs: await runsOf(tx, caseId),
        /** The sites on our list, whatever their terms say of programs: a person may open each. */
        sites: (await linesOf(tx, caseId)).sites.map((s) => s.host),
        text: await writeOut(tx, caseId),
      })),
    /** The whole case as the text of one file. */
    writeOut: (caseId: string) => inCase(caseId, null, (tx) => writeOut(tx, caseId)),
    stands: (caseId: string) => inCase(caseId, null, (tx) => cases.stands(tx, caseId)),

    // ---------- a run on a case. What it spends: run-money.ts ----------
    /** What an order would start. Nothing is written. */
    planRun: (o: runs.NewRun) =>
      inCase(o.caseId, o.who, async (tx, day): Promise<runs.RunPlan> => {
        const { versionId: _, ...plan } = await runs.planRun(tx, o, day);
        return plan;
      }),
    /** An order for one case. */
    orderRun: (o: runs.NewRun) => inCase(o.caseId, o.who, (tx, day) => runs.orderRun(tx, o, day)),
    /** Where a run stands, in numbers and keys. */
    runStands: async (runId: string) =>
      inCustomer(pool, await customerWith(pool, "run", runId), null, (tx) =>
        runs.runStands(tx, runId),
      ),
    /** A run as its page needs it (run-look.ts). */
    runToLookAt: async (runId: string) =>
      inCustomer(pool, await customerWith(pool, "run", runId), null, (tx) => runShown(tx, runId)),
    stopRun: async (runId: string, who: string) =>
      inCustomer(pool, await customerWith(pool, "run", runId), who, (tx) =>
        runs.stopRuns(tx, { runId }, { reason: "person" }),
      ),
    /** A stopped or failed run goes on, with a new limit when one is given. */
    goOnRun: async (runId: string, who: string, limitUsd?: string) =>
      inCustomer(pool, await customerWith(pool, "run", runId), who, (tx) =>
        runs.goOnRun(tx, runId, limitUsd),
      ),
    takeRun: (seconds: number) => runs.takeRun(pool, seconds),
    keepRun: (run: runs.RunHeld, seconds: number) =>
      inRun(run, RUNNER, (tx) => runs.keepRun(tx, run, seconds)),
    giveBackRun: (run: runs.RunHeld, how: Parameters<typeof runs.giveBackRun>[2]) =>
      inRun(run, RUNNER, (tx) => runs.giveBackRun(tx, run, how)),
    waitRun: (run: runs.RunHeld, how: Parameters<typeof runs.waitRun>[2]) =>
      inRun(run, RUNNER, (tx) => runs.waitRun(tx, run, how)),
    /** The case as this run sees it. Null: no longer this runner's. */
    runCase: (run: runs.TakenRun) =>
      inRun(run, RUNNER, async (tx) => runCase(tx, run, await today(tx))),
    /** The run's first step: the customer's lists. On one of them the run ends here. */
    door: (run: runs.TakenRun) =>
      inRun(run, RUNNER, async (tx) => door(tx, run, await today(tx))).catch(orNotMine),
    /** Measures the gate the run stands at, and does what the team's file says of it (run-gate.ts). */
    gate: (run: runs.TakenRun, due: Parameters<typeof atGate>[2]) =>
      inRun(run, RUNNER, async (tx) => atGate(tx, run, due, await today(tx))).catch(orNotMine),
    endRun: (run: runs.TakenRun, end: runs.RunEnd) =>
      inRun(run, RUNNER, async (tx) => {
        if ((await runs.caseOfMine(tx, run)) !== null) await keepPlaces(tx, run);
        return runs.endRun(tx, run, end);
      }),
    /** The needed places nobody looked at yet, for the order that goes back to the researcher. */
    openPlaces: (run: runs.TakenRun) => inRun(run, RUNNER, (tx) => openPlaces(tx, run)),
    /** The company's own logo, once a case (logo.ts), and the step that says what came of it. */
    keepLogo: (run: runs.TakenRun, logo: NewLogo | null, step: runs.RunStep) =>
      inRun(run, RUNNER, (tx) => keepLogo(tx, run, logo, step)).catch(orNotMine),
    hasLogo: (run: runs.TakenRun) => inRun(run, RUNNER, (tx) => hasLogo(tx, run.caseId)),
    /** Its work is done: the run ends, and its last score moves the case. False: no longer this runner's. */
    finishRun: (run: runs.TakenRun) =>
      inRun(run, RUNNER, async (tx) => {
        await keepPlaces(tx, run);
        return cases.finishRun(tx, run, await today(tx));
      }).catch(orNotMine),
    claimsOfRun: (run: runs.RunHeld) => inRun(run, RUNNER, (tx) => runs.claimsOfRun(tx, run.id)),
    saveTally: (run: runs.RunHeld, tally: object) =>
      inRun(run, RUNNER, (tx) => runs.saveTally(tx, run, tally)),
    addStep: (run: runs.RunHeld, step: runs.RunStep & { who: string }) =>
      inRun(run, step.who, (tx) => runs.addStep(tx, run, step)),
    stepsSaid: (run: runs.RunHeld) => inRun(run, RUNNER, (tx) => runs.stepsSaid(tx, run.id)),
    /** What the money wrapper needs for the calls of one talk. */
    moneyOf: (run: runs.RunHeld, by: RunCaller) => runMoney(pool, run, by),
    /**
     * Keeps a page an agent of this run opened, and the step that tells it: both or neither, so no page is opened twice
     * when the run goes on. "step" gets the page's id, null for what was no address. False: no longer this runner's.
     */
    pageRead: (
      run: runs.TakenRun,
      p: Pick<ReadPage, "who" | "look" | "listId">,
      step: (pageId: string | null) => runs.RunStep,
    ): Promise<boolean> =>
      inRun(run, p.who, async (tx) => {
        const id = await keepPage(tx, { ...p, caseId: run.caseId, run });
        if ((await runs.caseOfMine(tx, run)) === null) return false;
        await runs.writeCaseStep(tx, run.id, step(id));
        return true;
      }),
    /**
     * Keeps what a program read in the terms of a site, and the step that says so: both or neither. "terms" null: the
     * site had an error of its own, so there is nothing to keep. False: the run is no longer this runner's. What was read
     * is true all the same, so it stays.
     */
    termsRead: (run: runs.RunHeld, terms: NewTerms | null, step: runs.RunStep): Promise<boolean> =>
      inRun(run, TERMS_READER, async (tx) => {
        if (terms) await keepTerms(tx, terms);
        if ((await runs.caseOfMine(tx, run)) === null) return false;
        await runs.writeCaseStep(tx, run.id, step);
        return true;
      }),
    /** What a page this run read calls the file at this address. */
    linkWords: (run: runs.RunHeld, address: string) =>
      inRun(run, RUNNER, (tx) => linkWords(tx, run.id, address)),
    pageWords: (run: runs.RunHeld, pageId: string) =>
      inRun(run, RUNNER, (tx) => wordsOf(tx, pageId)),
    /**
     * What an agent of this run hands in when its work is done, and the step that says so: both or neither, so nothing
     * stands twice when the run goes on. Null: no longer this runner's. Throws Refused when a rule speaks against it.
     */
    handIn: async (
      run: runs.TakenRun,
      file: ClaimsFile | ChecksFile | ReadingFile | AgainstFile | IdeasFile,
      step: runs.RunStep,
    ): Promise<object | null> => {
      const h = { caseId: run.caseId, sha256: await sha256(JSON.stringify(file)), run };
      try {
        return await inRun(run, `agent:${file.by.agent}`, async (tx) => {
          const day = await today(tx);
          let after: object = {};
          if (file.format === "claims/1") {
            after = await cases.addClaims(tx, { ...h, file }, day);
            await keepPlaces(tx, run, file.places);
          } else if (file.format === "checks/1")
            after = await cases.addChecks(tx, { ...h, file }, day);
          else if (file.format === "reading/1") after = await addReading(tx, { ...h, file }, day);
          else if (file.format === "against/1") await addAgainst(tx, { ...h, file }, day);
          else {
            // The runner's case first, as for every other piece: nothing is written for one that isn't ours any more.
            await cases.held(tx, run.caseId, run);
            await addIdeas(tx, run, file.ideas);
          }
          await runs.writeCaseStep(tx, run.id, step);
          return after;
        });
      } catch (cause) {
        if (cause instanceof Refused && cause.lines[0] === runs.NOT_MINE) return null;
        throw cause;
      }
    },
  };
}
export type Customers = ReturnType<typeof customers>;
