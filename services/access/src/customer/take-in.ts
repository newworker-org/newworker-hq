// What a person or an agent hands in for a customer, and the lines that say what became of it. The commands
// (src/cli/customer.ts) and the screen (src/routes/cases.ts) both come through here, so a file means the same on both.
//
// The lines hold ids, keys, numbers and counts, never the name of a customer, a case or a person, and never an address:
// they may end up in a public log.

import { z } from "zod";
import { type After, type Customers, Refused } from "../data/customer/index.js";
import { sha256 } from "../sha256.js";
import { checksFile, claimsFile, type Read, readingFile, sourcesFile } from "./forms.js";
import { customerFrom, type Files, readText, teamFrom } from "./read.js";

export const need = <T>(r: Read<T>): T => {
  if (r.ok) return r.value;
  throw new Refused(r.faults);
};

export const NO_NAMES =
  "A version is written once and no erase reaches it: make sure no file here holds a person's name";

/** Where the case stands. Never the words of the next step: a person may have typed a name into them. */
export function standing(s: After): string[] {
  const lines = [`case ${s.no}, ${s.id}`];
  if (s.kind === "closed")
    lines.push(
      `state: ${s.state}, result ${s.result}${s.stopRule ? `, by the rule ${s.stopRule}` : ""}${s.stopClaim ? ` on claim ${s.stopClaim}` : ""}`,
    );
  else lines.push(`state: ${s.state}, next step by ${s.nextOn}, for ${s.owner}`);
  // A case that is closed or set aside asks nobody anything. What is open is still said.
  const asks = s.kind !== "closed" && s.kind !== "resting";
  const z = s.score;
  if (z) {
    lines.push(
      `score ${z.n} (${z.stage}): ${z.proven} proven, ${z.possible} possible, the line is ${z.line}: ${z.outcome}${z.asks && asks ? `, asks about ${z.asks}` : ""}${z.test ? ". A test answer stands behind it" : ""}`,
      `${z.checked} of ${z.claims} claims behind the points are checked`,
    );
  }
  if (z?.unsure && asks)
    lines.push(
      `${z.unsure} didn't know about the stop rule "${z.asks}", so the case stays here. Somebody else says yes or no: pnpm case:answer ${s.id} --about ${z.asks} --answer <yes|no> --text <words>`,
    );
  for (const rule of z?.warnings ?? [])
    lines.push(
      `A warning stands (${rule}): read it on the page of the case before the first message`,
    );
  if (s.stays === "unchecked") lines.push("The case waits for the checker before it goes on");
  if (s.stays === "in_hand")
    lines.push("A person has this case in hand, so the score did not move it");
  type Open = NonNullable<typeof z>["openSignals"][number];
  const isHalf = (u: Open) => u.said === "half" && u.heldBack === null;
  const list = (which: (u: Open) => boolean) =>
    (z?.openSignals ?? [])
      .filter(which)
      .map(
        (u) =>
          `${u.signal} (${u.open} points open${u.heldBack ? `, the answer was ${u.said}, held back: ${u.heldBack}` : ""})`,
      )
      .join(", ");
  const unknown = list((u) => !isHalf(u));
  if (unknown) lines.push(`Unknown: ${unknown}`);
  const inVain = list((u) => isHalf(u) && u.askedInVain);
  if (inVain) lines.push(`Half proven, and nobody who was asked knew the rest: ${inVain}`);
  const rest = list((u) => isHalf(u) && !u.askedInVain);
  if (rest) lines.push(`${asks ? "Only the customer knows the rest" : "Half proven"}: ${rest}`);
  for (const r of z?.unknownRules ?? [])
    if (r.lookUp && asks)
      lines.push(
        `A person looks up the stop rule "${r.rule}" before the first message: the page of the case says where`,
      );
    else if (!r.warns)
      lines.push(
        `Nobody could answer the stop rule "${r.rule}": whoever decides must know${r.heldBack ? ` (the answer was ${r.said}, held back: ${r.heldBack})` : ""}`,
      );
  return lines;
}

/** The number each key of a file got in the case: later files name claims by it. */
const numbersOf = (numbers: Record<string, number>) =>
  Object.entries(numbers)
    .map(([key, no]) => `${key} = ${no}`)
    .join(", ");

export async function customerIn(db: Customers, files: Files, who: string): Promise<string[]> {
  const done = await db.load(need(customerFrom(files)), who);
  return [`customer ${done.id}: ${done.changed} rows written`];
}

type Version = { productId: string; folder: string; who: string };
export async function teamIn(db: Customers, files: Files, v: Version): Promise<string[]> {
  const version = need(teamFrom(v.folder, files));
  const saved = await db.loadTeam({ ...v, version });
  return [
    `version ${saved.n}, ${saved.id}${saved.added ? "" : ": it was here already, nothing written"}`,
    NO_NAMES,
  ];
}

/** The list of sites whose terms somebody read. */
export async function sitesIn(
  db: Customers,
  name: string,
  text: string | undefined,
  who: string,
): Promise<string[]> {
  const file = need(readText(name, text, sourcesFile));
  const { n, id, added } = await db.loadSites({ file, who });
  const of = (verdict: string) => file.sources.filter((s) => s.verdict === verdict).length;
  return [
    `list of sites ${n}, ${id}: ${added ? `${of("open")} open, ${of("ask")} that want${of("ask") === 1 ? "s" : ""} to be asked first, ${of("closed")} closed` : "it was here already, nothing written"}`,
  ];
}

/**
 * Files as they come from a screen: what they are decides what becomes of them.
 */
export async function filesIn(
  db: Customers,
  files: Files,
  { to, folder, who }: { to: string | null; folder: string; who: string },
): Promise<{ lines: string[]; case?: string }> {
  const refuse = (line: string): never => {
    throw new Refused([line]);
  };
  const [first] = files;
  if (!first) return refuse("No file came");
  if (files.has("customer.yaml")) {
    if (files.size > 1) refuse("customer.yaml comes alone");
    return { lines: await customerIn(db, files, who) };
  }
  const isId = z.guid().safeParse(to).success;
  if (files.has("team.yaml")) {
    if (to === null || !isId) return refuse("Say which product this team is for");
    return { lines: await teamIn(db, files, { productId: to, folder, who }) };
  }
  if (to === null || !isId) return refuse("Say which case this file is for");
  if (files.size > 1) refuse("A case takes one file at a time, in the order they were made");
  return { lines: await workIn(db, to, ...first), case: to };
}

/** What a researcher, a checker and a writer hand in. */
const WORK = ["claims/1", "checks/1", "reading/1"] as const;

/** A file of an agent. It names the agent itself. */
export async function workIn(
  db: Customers,
  caseId: string,
  name: string,
  text: string | undefined,
  formats: readonly (typeof WORK)[number][] = WORK,
): Promise<string[]> {
  const handIn = async <S extends z.ZodType>(form: S) => ({
    caseId,
    file: need(readText(name, text, form)),
    sha256: await sha256(text ?? ""),
  });
  const { format } = need(readText(name, text, z.looseObject({ format: z.enum(formats) })));
  if (format === "checks/1") return standing(await db.addChecks(await handIn(checksFile)));
  if (format === "claims/1") {
    const s = await db.addClaims(await handIn(claimsFile));
    return [...standing(s), `claims: ${numbersOf(s.numbers)}`];
  }
  const { numbers, without, ...s } = await db.addReading(await handIn(readingFile));
  const none = without.length > 0 ? [`No line for: ${without.join(", ")}`] : [];
  return [...standing(s), `lines: ${numbersOf(numbers)}`, ...none];
}
