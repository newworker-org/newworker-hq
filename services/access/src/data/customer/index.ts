// A customer, its team and its cases: every piece of work on them, one transaction each. The rest of the service never
// writes SQL for these tables. The commands (src/cli/customer.ts) call this today, the runs of group 2 will.

import type { ChecksFile, ClaimsFile, CustomerFile, ReadingFile } from "../../customer/forms.js";
import type { Doors } from "../../pages/doors.js";
import type { Clock, DbPool } from "../../platform/types.js";
import * as cases from "./case.js";
import { load, loadTeam, type NewVersion } from "./customer.js";
import { names, type Shelf, shelf } from "./look.js";
import { firstOn, keepPage, linesOf, type ReadPage, sitesToRead } from "./pages.js";
import { addReading } from "./reading.js";
import { loadSites, type NewSites } from "./sites.js";
import { type CustomerTx, customerWith, everyCustomer, idOfShort, inCustomer } from "./tx.js";
import { writeOut } from "./written.js";

export type { After, Stands } from "./case.js";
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
    doors: async (caseId: string): Promise<Doors & { listId: string | null }> => ({
      ...(await inCase(caseId, null, (tx) => linesOf(tx, caseId))),
      first: (host) => firstOn(pool, caseId, host),
    }),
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
        names: await names(tx, caseId),
        text: await writeOut(tx, caseId),
      })),
    /** The whole case as the text of one file. */
    writeOut: (caseId: string) => inCase(caseId, null, (tx) => writeOut(tx, caseId)),
    stands: (caseId: string) => inCase(caseId, null, (tx) => cases.stands(tx, caseId)),
  };
}
export type Customers = ReturnType<typeof customers>;
