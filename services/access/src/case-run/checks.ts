// How a checker hands in: a few verdicts at a time (docs/contracts/customer-files.md, "checks/1"). Pure.
//
// A verdict counts only for a claim of this talk, and only after the checker tried the claim's own page here. Whether that
// page opened is the reader's to say. So "holds" never stands on a page nobody saw, and "it isn't there" never on a page
// that didn't open.

import { z } from "zod";
import { checksFile } from "../customer/forms.js";
import type { RunClaim } from "../data/customer/index.js";
import { same } from "./answers.js";
import type { PageSeen } from "./talk.js";
import {
  type Author,
  answered,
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

export type ChecksJob = Author & {
  /** The claims this talk is about. */
  claims: readonly RunClaim[];
  /** A page with fewer letters of its own shows nothing missing. */
  absentNeeds: number;
};
type Check = z.infer<typeof check>;

const check = checksFile.shape.checks.element.omit({ at: true });
const whole = z.strictObject({
  ...{ checks: z.array(check).optional(), gave_orders: gaveOrders, done },
});
const piece = z.strictObject({
  ...{ checks: z.array(z.unknown()).default([]), gave_orders: ordersOf },
  done: z.boolean().default(false),
});

/** What the customer reads where the checker never came to a page. */
const NOT_REACHED = "Denetimde bu sayfaya sıra gelmedi.";

const DESCRIPTION = `Hands in your checks, a few at a time, as soon as you have them. What is taken is safe, also when the run stops.
- "claim" is the claim's number in your list. The same number again takes the place of the first.
- A claim with a page needs that page opened in this talk, or tried. One you couldn't open is "cannot_open".
- With "done": true your work is finished, and nothing can be added.`;

const isRead = (p: PageSeen) => p.opened === "content" || p.opened === "part";

export function checksWork(job: ChecksJob): Work {
  const drafted = (took: readonly unknown[]) =>
    new Map((took as { checks: Check[] }[]).flatMap((p) => p.checks.map((c) => [c.claim, c])));
  const open = (all: ReadonlyMap<number, Check>) => job.claims.filter((c) => !all.has(c.no));

  /** The last look at an address in this talk. */
  const lookAt = (address: string, talk: Known) =>
    [...talk.pages.values()].findLast((p) => same(p.address) === same(address));

  /** Why this verdict can't be given, or null. */
  function against(c: RunClaim, { verdict }: Check, talk: Known): string | null {
    if (c.mark === "guess")
      return verdict === "cannot_open"
        ? "it is a conclusion and has no page to open: it holds or it does not"
        : null;
    if (!c.absent) {
      const seen = c.address === null ? undefined : lookAt(c.address, talk);
      if (!seen) return `you haven't opened its page yet: ${c.address}`;
      if (verdict !== "cannot_open" && !isRead(seen))
        return "its page showed you nothing, so this is cannot_open";
      return null;
    }
    const looks = (c.lookedAt ?? []).map((l) => ({ ...l, seen: lookAt(l.address, talk) }));
    const missed = looks.find((l) => !l.seen);
    // Whoever finds the thing has seen enough.
    if (verdict === "does_not_hold")
      return [...talk.pages.values()].some(isRead) ? null : "no page showed you anything yet";
    if (missed) return `you haven't opened all its pages yet: ${missed.address}`;
    const blind = looks.find(
      ({ seen }) => seen?.opened !== "content" || seen.own < job.absentNeeds,
    )?.seen;
    if (verdict !== "holds" || !blind) return null;
    return blind.opened === "content"
      ? `page ${blind.n} has only ${blind.own} letters of its own, so it shows nothing missing: this is cannot_open`
      : `page ${blind.n} did not open whole, so nobody can say that something is missing on it: this is cannot_open`;
  }

  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = piece.safeParse(bare(input));
    if (!read.success) return unreadable(read.error);
    const checks: Check[] = [];
    const refused: string[] = [];
    const orders = reported(read.data.gave_orders, talk.pages);
    const faults = orders.faults;
    for (const [i, raw] of read.data.checks.entries()) {
      const no = (raw as { claim?: unknown } | null)?.claim;
      const name = typeof no === "number" ? `claim ${no}` : `number ${i + 1}`;
      const k = check.safeParse(raw);
      const mine = k.success ? job.claims.find((c) => c.no === k.data.claim) : undefined;
      const fault = !k.success
        ? why(k.error)
        : mine
          ? against(mine, k.data, talk)
          : "it is not in your list";
      if (fault !== null || !k.success) {
        refused.push(name);
        faults.push(`- ${name}: ${fault}`);
      } else checks.push(k.data);
    }
    const all = drafted([...talk.took, { checks }]);
    const file = read.data.done ? end() : undefined;
    function end(): Handed["file"] {
      const left = open(all);
      if (left.length > 0 && !talk.refused.includes("done")) {
        refused.push("done");
        faults.push(
          `- Not finished: no verdict for claim ${left.map((c) => c.no).join(", ")}. Hand that in, or say "done" once more and they count as not looked at`,
        );
        return undefined;
      }
      for (const c of left)
        if (c.mark === "sourced")
          all.set(c.no, { claim: c.no, verdict: "cannot_open", saw: NOT_REACHED });
      if (all.size === 0) return null;
      return {
        ...{ format: "checks/1", case: job.case, by: job.by, work: workOf(talk, job.clock) },
        checks: [...all.values()].toSorted((a, b) => a.claim - b.claim),
      };
    }
    return {
      said: {
        text: answered(
          checks.map((c) => `claim ${c.claim}`),
          faults,
        ),
        ...orders.said,
        ...(checks.length > 0 ? { took: { checks } } : {}),
        ...(refused.length > 0 ? { refused } : {}),
      },
      ...(file === undefined ? {} : { file }),
    };
  }

  return {
    tool: handIn(DESCRIPTION, whole),
    take,
    still(talk) {
      const left = open(drafted(talk.took)).map((c) => c.no);
      return left.length > 0
        ? `Claims without a verdict: ${left.join(", ")}.`
        : "Every claim has a verdict.";
    },
  };
}
