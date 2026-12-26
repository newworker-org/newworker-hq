// How a researcher hands in: a few claims at a time, while it reads (docs/contracts/customer-files.md, "claims/1"). Pure.
//
// The agent names a page by its number. Where the page is, what it is called, its day, when it was read and whether it opened
// is the reader's to say, so code writes that. And code looks the quote up in the text we kept, at once: words that don't
// stand there are refused while the agent still has the page before it.
//
// What was taken stands in the step of its call. So nothing stands twice when a run goes on after a crash, and a claim handed
// in again under the same key takes the place of the first. At the end the pieces are one claims/1 file, which is held
// against the same rules as every other one (claimsFaults), once here and once more where it is saved.

import { z } from "zod";
import {
  askedOf,
  type ClaimsFile,
  claimsFaults,
  claimsFile,
  type Earlier,
  isAsked,
  type VersionFile,
} from "../customer/forms.js";
import { type Known as Named, unlabelled } from "../customer/labels.js";
import { even } from "../pages/even.js";
import { hasIdentity } from "../pages/numbers.js";
import { atSheet, sheetOf } from "../pages/sheets.js";
import type { Look } from "../pages/types.js";
import type { LeftOut, PageSeen } from "./talk.js";
import {
  type Author,
  answered as answerOf,
  bare,
  done,
  gaveOrders,
  type Handed,
  handIn,
  type Known,
  ordersOf,
  reported,
  unreadable,
  type Work,
  why,
  workOf,
} from "./work.js";

export type ClaimsJob = Author &
  Named &
  Pick<ClaimsFile, "stage" | "depth"> & {
    version: VersionFile;
    mode: string;
    /** The claims the case has already, by number. A tie or an answer may name them. */
    before: ReadonlyMap<number, Earlier>;
    /** The questions that have a claim already which didn't fall. */
    has: ReadonlySet<string>;
    /** The signals and rules that have an answer already, other than unknown. They may be answered again. */
    said: ReadonlySet<string>;
    /** A repair: only these questions and answers are open. Left out: all that the depth asks. */
    only?: { questions: ReadonlySet<string>; answers: ReadonlySet<string> };
    /** All words we kept of a page: its text, its title, its links. */
    words: (page: PageSeen) => Promise<string[]>;
    /** A page with fewer letters of its own shows nothing missing. */
    absentNeeds: number;
  };

type Claim = ClaimsFile["claims"][number];
type Piece = Pick<ClaimsFile, "claims" | "ties" | "signals" | "stops"> & {
  places?: NonNullable<ClaimsFile["places"]>;
};

// What the customer reads where nothing was found or nothing held. One claim each, in place of an answer.
const NOT_LOOKED = "Bu soruya bakılmadı.";
const NOT_PROVEN = "Bulduğumuz cevabı sayfasında doğrulayamadık.";

// ---------- the form ----------
const form = claimsFile.shape;
const pageNumber = z.number().int().min(1);
/** A claim as claims/1 has it, without what code writes from the page. */
const claim = form.claims.element.omit({ source: true, read_at: true, test: true }).extend({
  absent: z.boolean().optional(),
  page: pageNumber.optional().describe("sourced: the number of the page that says it"),
  looked_at: z
    .array(pageNumber)
    .min(1)
    .optional()
    .describe("absent and unknown: the numbers of the pages you looked at"),
});
const tie = form.ties.unwrap().element;
const signal = form.signals.element;
const stop = form.stops.unwrap().element;
const place = form.places.unwrap().element;
const whole = z.strictObject({
  ...{ claims: z.array(claim).optional(), ties: z.array(tie).optional() },
  ...{ signals: z.array(signal).optional(), stops: z.array(stop).optional() },
  places: form.places.describe(
    "places of your list you opened no page of: not_there the company has none, person only a person can see it, not_reached you didn't come to it. One line why. Places you read are written from your pages",
  ),
  ...{ gave_orders: gaveOrders, done },
  note: z
    .string()
    .max(2000)
    .optional()
    .describe(
      "with the last piece, for a person: sites that refused, what only a person can see, what you would look at next",
    ),
});
const list = z.array(z.unknown()).default([]);
const piece = z.strictObject({
  ...{
    claims: list,
    ties: list,
    signals: list,
    stops: list,
    places: list,
    done: z.boolean().default(false),
  },
  ...{ gave_orders: ordersOf, note: z.string().max(2000).optional() },
});

const DESCRIPTION = `Hands in your work, a few claims at a time, as soon as you have them. What is taken is safe, also when the run stops.
- A claim names its page by number, as "open" gave it: "page" for a sourced one, "looked_at" for an absent or unknown one. Leave out the address, the title, the page's day and the time: they are written from the page.
- "quote" is looked up on the page at once, letter by letter.
- The same "key" again takes the place of the first. A claim that is refused twice is left out, and its question becomes unknown.
- "signals" and "stops" name claims that were taken, so hand them in with the last claims or after them.
- With "done": true your work is finished, and nothing can be added.`;

// ---------- words on a page ----------
/** How a page counts in a claim: one we stayed out of refused, and one the line broke on showed nothing. */
const openedAs = (opened: Look["opened"]) =>
  opened === "shut" ? "refused" : opened === "failed" ? "empty" : opened;
const asLooked = (p: PageSeen) => ({ address: p.address, opened: openedAs(p.opened) });

export function claimsWork(job: ClaimsJob): Work {
  const { team } = job.version;
  const asked = askedOf(team).filter((q) => isAsked(q.depth, job.depth));
  const fed = new Set(asked.flatMap((q) => q.feeds));
  const myPlaces = new Set(
    (team.places ?? []).flatMap((f) => f.places.filter((p) => p.on !== false).map((p) => p.key)),
  );
  const everyQuestion = new Set(team.questions.map((q) => q.key));

  /** Each claim with a person's name in it under their label, also one that came before the name was known. */
  function labelled(claims: Claim[]): Claim[] {
    const labels = unlabelled(claims, team, { ...job, company: [job.case, ...job.company] });
    return claims.map((c) => {
      const label = labels.get(c.key);
      return label === undefined ? c : { ...c, about_person: label };
    });
  }

  /** All that was taken so far, each thing once, as it was said last. */
  function drafted(took: readonly unknown[]): Piece {
    const claims = new Map<string, Claim>();
    const ties = new Map<string, Piece["ties"][number]>();
    const signals = new Map<string, Piece["signals"][number]>();
    const stops = new Map<string, Piece["stops"][number]>();
    const places = new Map<string, NonNullable<Piece["places"]>[number]>();
    for (const p of took as Partial<Piece>[]) {
      for (const c of p.claims ?? []) claims.set(c.key, c);
      for (const t of p.ties ?? []) ties.set(`${t.from} ${t.to} ${t.kind}`, t);
      for (const s of p.signals ?? []) signals.set(s.signal, s);
      for (const s of p.stops ?? []) stops.set(s.rule, s);
      for (const x of p.places ?? []) places.set(x.place, x);
    }
    return {
      ...{ claims: labelled([...claims.values()]), ties: [...ties.values()] },
      ...{ signals: [...signals.values()], stops: [...stops.values()] },
      ...(places.size > 0 ? { places: [...places.values()] } : {}),
    };
  }
  const fileOf = (all: Piece, talk: Known): ClaimsFile => ({
    ...{ format: "claims/1", case: job.case, by: job.by, stage: job.stage, depth: job.depth },
    ...{ work: workOf(talk, job.clock), ...all },
  });
  /** What the rules say of these things alone. That a question is still open is asked at the end. */
  const faultsOf = (all: Partial<Piece>, talk: Known, about: string) =>
    claimsFaults(
      fileOf({ claims: [], ties: [], signals: [], stops: [], ...all }, talk),
      job.version,
      everyQuestion,
      job.before,
    ).map((f) => f.replace(`${about}: `, "").replace(/^ties: /, ""));

  const missing = (all: Piece) => {
    const mine = all.claims.map((c) => c.question);
    if (job.only) return [...job.only.questions].filter((q) => !mine.includes(q));
    const have = new Set([...job.has, ...mine]);
    return asked.filter((q) => q.must && !have.has(q.key)).map((q) => q.key);
  };
  const unanswered = (all: Piece) => {
    const isOpen = ({ key }: { key: string }) =>
      job.only ? job.only.answers.has(key) : fed.has(key) && !job.said.has(key);
    const signals = team.score.flatMap((p) => p.signals).filter(isOpen);
    const stops = team.stop_rules.filter(
      (r) => r.active && !r.list && !r.view && job.mode in r.modes && isOpen(r),
    );
    return [
      ...signals
        .filter((s) => !all.signals.some((x) => x.signal === s.key))
        .map((s) => `signal ${s.key}`),
      ...stops.filter((r) => !all.stops.some((x) => x.rule === r.key)).map((r) => `stop ${r.key}`),
    ];
  };

  /** A claim of the agent as claims/1 has it, or why not. */
  async function claimOf(raw: unknown, talk: Known): Promise<Claim | string> {
    const read = claim.safeParse(raw);
    if (!read.success) return why(read.error);
    const { page: n, looked_at: numbers, ...c } = read.data;
    if (hasIdentity(Object.values(c).join("\n"))) return "leave the identity number out";
    const no = [n, ...(numbers ?? [])].find((x) => x !== undefined && !talk.pages.has(x));
    if (no !== undefined) return `there is no page ${no}`;
    const isQuoted = c.mark === "sourced" && !c.absent;
    // One that saw nothing may name its page in either field: it means the same.
    const looks = new Set([...(numbers ?? []), ...(isQuoted || n === undefined ? [] : [n])]);
    const looked = [...looks].flatMap((x) => talk.pages.get(x) ?? []);
    const short = looked.find((p) => p.opened === "content" && p.own < job.absentNeeds);
    if (c.absent && short)
      return `page ${short.n} has only ${short.own} letters of its own, so it shows nothing missing. Write unknown, not absent`;
    const lookedAt = looked.length > 0 ? { looked_at: looked.map(asLooked) } : {};
    const last = looked
      .map((p) => p.at)
      .toSorted()
      .at(-1);
    let full: Claim;
    if (isQuoted) {
      const page = n === undefined ? undefined : talk.pages.get(n);
      if (!page || !c.quote) return "sourced needs page and quote";
      if (page.opened !== "content" && page.opened !== "part") return `page ${n} did not open`;
      const quote = even(c.quote);
      const words = await job.words(page);
      if (!words.some((w) => even(w).includes(quote)))
        return `page ${n} does not say this, letter by letter. Copy the quote from the page, one unbroken piece`;
      const title = (page.title ?? new URL(page.address).hostname).slice(0, 500);
      const address = atSheet(page.address, sheetOf(words[0] ?? "", c.quote));
      const source = { address, title, date: page.day };
      full = { ...c, absent: false, test: false, ...lookedAt, source, read_at: page.at };
    } else
      full = {
        ...{ ...c, absent: c.absent ?? false, test: false, ...lookedAt },
        ...(last === undefined ? {} : { read_at: last }),
      };
    const faults = faultsOf({ claims: [full] }, talk, `claim ${c.key}`);
    return faults.length > 0 ? faults.join("; ") : full;
  }

  /** An unknown for every must question that is still open, so the file says that nobody answered it. */
  function filled(all: Piece, talk: Known, left: readonly LeftOut[]): Piece {
    const last = [...talk.pages.values()].at(-1);
    const more = missing(all).flatMap((question, i): Claim[] => {
      const out = left.find((l) => l.question === question);
      const page = talk.pages.get(out?.page ?? 0) ?? last;
      if (!page) return [];
      return [
        {
          ...{ key: `code-${i + 1}`, question, mark: "unknown", absent: false, test: false },
          ...{ text: out || job.only ? NOT_PROVEN : NOT_LOOKED, looked_at: [asLooked(page)] },
          read_at: page.at,
        },
      ];
    });
    return { ...all, claims: [...all.claims, ...more] };
  }

  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = piece.safeParse(bare(input));
    if (!read.success) return unreadable(read.error);
    const given = read.data;
    const took: Piece = { claims: [], ties: [], signals: [], stops: [] };
    const names: string[] = [];
    const refused: string[] = [];
    const left: LeftOut[] = [];
    const orders = reported(given.gave_orders, talk.pages);
    const faults = orders.faults;
    const all = () => drafted([...talk.took, took]);
    const no = (name: string, reason: string) => {
      refused.push(name);
      faults.push(`- ${name.replace(/^claim /, "")}: ${reason}`);
    };

    for (const [i, raw] of given.claims.entries()) {
      const key = String((raw as { key?: unknown } | null)?.key ?? `number ${i + 1}`);
      const name = `claim ${key}`;
      const before = talk.refused.filter((r) => r === name).length;
      if (before >= 2) {
        faults.push(`- ${key}: it was refused twice, so it stays out`);
        continue;
      }
      const c = await claimOf(raw, talk);
      if (typeof c === "string") {
        no(name, before === 1 ? `${c}. Refused twice, so it is left out` : c);
        const { question, page } = (raw ?? {}) as { question?: unknown; page?: unknown };
        if (before === 1 && typeof question === "string" && everyQuestion.has(question))
          left.push({ key, question, page: typeof page === "number" ? page : null });
      } else {
        took.claims.push(c);
        names.push(c.key);
      }
    }
    const rest = <K extends "ties" | "signals" | "stops">(
      kind: K,
      type: z.ZodType<Piece[K][number]>,
      nameOf: (x: Piece[K][number]) => string,
    ) => {
      for (const [i, raw] of given[kind].entries()) {
        const x = type.safeParse(raw);
        if (!x.success) {
          no(`${kind} ${i + 1}`, why(x.error));
          continue;
        }
        const name = nameOf(x.data);
        const found = faultsOf({ claims: all().claims, [kind]: [x.data] }, talk, name);
        if (found.length > 0) no(name, found.join("; "));
        else {
          (took[kind] as Piece[K][number][]).push(x.data);
          if (kind !== "ties") names.push(name);
        }
      }
    };
    rest("ties", tie, (t) => `tie ${t.from} to ${t.to}`);
    rest("signals", signal, (s) => `signal ${s.signal}`);
    rest("stops", stop, (s) => `stop ${s.rule}`);
    for (const [i, raw] of given.places.entries()) {
      const x = place.safeParse(raw);
      const isKnown = x.success && myPlaces.has(x.data.place);
      if (!x.success) no(`place ${i + 1}`, why(x.error));
      else if (!isKnown) no(`place ${x.data.place}`, "it is not in your list of places");
      else {
        took.places = [...(took.places ?? []), x.data];
        names.push(`place ${x.data.place}`);
      }
    }

    const file = given.done ? end() : undefined;
    function end(): ClaimsFile | undefined {
      const questions = missing(all()).join(", ");
      const open = [...(questions ? [`question ${questions}`] : []), ...unanswered(all())];
      // Said once. The second time it is the agent's word that there is no more to say.
      if (open.length > 0 && !talk.refused.includes("done")) {
        refused.push("done");
        faults.push(
          `- Not finished: nothing was said to ${open.join(", ")}. Hand that in, or say "done" once more and it becomes unknown`,
        );
        return undefined;
      }
      const whole = filled(all(), talk, [...talk.left, ...left]);
      // Nothing new is an answer too, when the case has something already: its score is made again.
      if (missing(whole).length > 0 || (whole.claims.length === 0 && job.before.size === 0)) {
        refused.push("done");
        faults.push("- Not finished: no page was opened, so there is nothing to hand in");
        return undefined;
      }
      return fileOf(whole, talk);
    }

    const isEmpty = names.length === 0 && took.ties.length === 0;
    const text = answerOf([...names, ...took.ties.map(() => "a tie")], faults);
    return {
      said: {
        ...{ text, ...(isEmpty ? {} : { took }), ...(refused.length > 0 ? { refused } : {}) },
        ...(left.length > 0 ? { left } : {}),
        ...(given.note === undefined ? {} : { note: given.note }),
        ...orders.said,
      },
      ...(file ? { file } : {}),
    };
  }

  return {
    tool: handIn(DESCRIPTION, whole),
    take,
    still(talk) {
      const open = missing(drafted(talk.took));
      return open.length > 0
        ? `Must questions without a claim: ${open.join(", ")}.`
        : "Every must question has a claim.";
    },
  };
}
