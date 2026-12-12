// The live round's read, asked every 2 s while the round is open (design 1, part 10.5; api.md, R2.1).
//
// On the way in the screen reads the round's events from the first, a page of 200 at a time with no pause: those
// were written before the page opened and stand still (`standing`). After that, only what the round writes pops.
// The figures in the foot are never held back: they come from the read itself, not from the events. A reset (the
// database was restored) drops what is known and reads again from the first. A failed read waits 10 s and asks again.

import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client.js";
import type { Halt } from "./Foot.js";
import type { LiveReply } from "./samples.js";

export const POLL_MS = 2_000;
export const ERROR_MS = 10_000;
/** A full page: more waits behind it. */
const PAGE = 200;

export type LiveEvent = LiveReply["events"][number] & { standing: boolean };
export type LiveState = {
  reply: LiveReply | null;
  events: LiveEvent[];
  /** True once the events written before the page opened are all in. */
  caughtUp: boolean;
  /** Why the round stands still, from its job (Foot.tsx haltOf); the Brain's page adds it. */
  halt?: Halt;
  /** Where the card the round waits on opens, while it waits for a person; the Brain's page adds it. */
  answer?: string | null;
  /** Whether this role may close the round (founder or engineer: the end-job route); the Brain's page adds it. */
  canClose?: boolean;
};

type Fetch = (after: string | null, stop: AbortSignal) => Promise<LiveReply>;

/** The state of one open round. `rootId` null: no open round, nothing is asked. */
export function useLiveRound(slug: string, rootId: string | null, fetch?: Fetch): LiveState {
  const [state, setState] = useState<LiveState>({ reply: null, events: [], caughtUp: false });
  const ask = useRef<Fetch>(
    fetch ?? ((after, stop) => api.roundLive(slug, rootId ?? "", after, stop)),
  );
  ask.current = fetch ?? ((after, stop) => api.roundLive(slug, rootId ?? "", after, stop));
  useEffect(() => {
    setState({ reply: null, events: [], caughtUp: false });
    if (rootId === null) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor = "0";
    let caughtUp = false;
    const seen = new Set<string>();
    const turn = async () => {
      let wait = POLL_MS;
      try {
        const reply = await ask.current(cursor, stop.signal);
        if (stop.signal.aborted) return;
        if (reply.reset) {
          seen.clear();
          caughtUp = false;
          cursor = "0";
          setState({ reply, events: [], caughtUp: false });
          wait = 0;
        } else {
          const fresh = reply.events.filter((e) => !seen.has(e.seq));
          for (const e of fresh) seen.add(e.seq);
          const standing = !caughtUp;
          if (reply.events.length < PAGE) caughtUp = true;
          else wait = 0;
          cursor = reply.cursor;
          const done = caughtUp;
          setState((was) => ({
            reply,
            events:
              fresh.length === 0
                ? was.events
                : [...was.events, ...fresh.map((e) => ({ ...e, standing }))],
            caughtUp: done,
          }));
        }
        // An ended round is read once more and then left.
        if (!["queued", "running", "waiting", "person"].includes(reply.round.state) && caughtUp)
          return;
      } catch {
        if (stop.signal.aborted) return;
        wait = ERROR_MS;
      }
      timer = setTimeout(turn, wait);
    };
    void turn();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [rootId]);
  return state;
}
