// The pace of the pops (design 1, part 10.5), with no screen in it: which fact is born when. A plain class the
// layer (Pops.tsx) asks each frame, and the tests drive with a recorded round at its real times.
//
// - At most four births in a second: at least 250 ms between two. At most six dots in flight.
// - Facts that come faster wait in line, in the order written.
// - More than 40 waiting: the rest of the line goes in groups, one dot for up to 10 facts of the same site and topic.
//   No fact is skipped: a group lands as that many facts.
// - Every other event (a topic, a link, a fact passed or thrown out) is let out once every fact written before it has
//   landed: a link is drawn only when both its ends are in place, and a verdict falls on a fact that stands.

export const BIRTH_GAP_MS = 250;
export const MOST_IN_FLIGHT = 6;
export const GROUP_OVER = 40;
export const GROUP_MOST = 10;

/** What the pace needs of an event: its number, its kind, and for a fact its site and topic. */
export type PaceEvent = {
  seq: string;
  kind: "fact" | "topic" | "link" | "passed" | "thrown";
  host: string | null;
  topic_id: string | null;
};

/** One dot to start now: one fact, or a group of facts of one site and topic. */
export type Birth<E extends PaceEvent> = { id: string; facts: E[] };

export class Pace<E extends PaceEvent> {
  private line: E[][] = [];
  private others: E[] = [];
  private flying = new Map<string, E[]>();
  private lastBirth = Number.NEGATIVE_INFINITY;

  /** Events in the order written. */
  push(events: readonly E[]) {
    for (const e of events) {
      if (e.kind === "fact") this.line.push([e]);
      else this.others.push(e);
    }
    this.group();
  }

  /** How many facts wait (a group counts its facts). */
  get waiting(): number {
    return this.line.reduce((n, g) => n + g.length, 0);
  }

  get inFlight(): number {
    return this.flying.size;
  }

  /** The dots to start now: at most one, as the gap and the room in the air allow. */
  births(now: number): Birth<E>[] {
    if (this.line.length === 0) return [];
    if (this.flying.size >= MOST_IN_FLIGHT) return [];
    if (now - this.lastBirth < BIRTH_GAP_MS) return [];
    const facts = this.line.shift() as E[];
    const id = (facts[0] as E).seq;
    this.flying.set(id, facts);
    this.lastBirth = now;
    return [{ id, facts }];
  }

  /** A dot has landed: its facts stand. */
  land(id: string) {
    this.flying.delete(id);
  }

  /** The other events whose earlier facts have all landed, in the order written. */
  release(): E[] {
    const open = [...this.line.flat(), ...[...this.flying.values()].flat()].map((e) =>
      BigInt(e.seq),
    );
    const first = open.length === 0 ? null : open.reduce((a, b) => (a < b ? a : b));
    const out: E[] = [];
    while (this.others.length > 0) {
      const e = this.others[0] as E;
      if (first !== null && BigInt(e.seq) > first) break;
      out.push(e);
      this.others.shift();
    }
    return out;
  }

  /** Past 40 waiting, the line's tail goes in groups of one site and topic, up to 10, in the order written. */
  private group() {
    if (this.waiting <= GROUP_OVER) return;
    // The first 40 facts stay one by one; what comes after them is folded.
    let kept = 0;
    let at = 0;
    while (at < this.line.length && kept + (this.line[at] as E[]).length <= GROUP_OVER) {
      kept += (this.line[at] as E[]).length;
      at++;
    }
    const head = this.line.slice(0, at);
    const out: E[][] = [];
    for (const g of this.line.slice(at)) {
      const last = out[out.length - 1];
      const e = g[0] as E;
      const l = last?.[0];
      if (
        last &&
        l &&
        l.host === e.host &&
        l.topic_id === e.topic_id &&
        last.length + g.length <= GROUP_MOST
      ) {
        last.push(...g);
      } else out.push([...g]);
    }
    this.line = [...head, ...out];
  }
}

/** The glide's time for a distance in px (10.4): 420 ms plus half a ms a px, never under 500 or over 900. */
export function glideMs(px: number): number {
  return Math.min(900, Math.max(500, 420 + px / 2));
}

/** A link's growing time (10.4): 300 ms plus 0.4 ms a px, never under 350 or over 700. */
export function lineMs(px: number): number {
  return Math.min(700, Math.max(350, 300 + px * 0.4));
}

/** The whole life of a dot in the air: birth 220, hold 120, the glide, landing 180. */
export const flightMs = (px: number) => 220 + 120 + glideMs(px) + 180;
