// The top line, "Şu an okuyor" (design 1, part 10.2): the live square, the step's verb, the site's mark and name, the
// address after it, "3. sayfa". It changes at most once in 600 ms: faster pages show only the newest. The old words
// slide up and fade (120 ms), the new come from below (180 ms). The site's mark is its first letter, never a
// picture from the site. A host and an address are text from the web: plain text, never a link.

import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client.js";
import { Button } from "../../ui/parts/Button.js";
import { Alive } from "../../upload/Alive.js";
import { type Halt, haltOf } from "./Foot.js";
import { DOING, doingTail, type RoundLive, words } from "./words.js";

export const CHANGE_MS = 600;
/** The address is cut in the middle at this many letters (10.2). */
export const ADDRESS_CUT = 48;

export function cutMiddle(text: string, n = ADDRESS_CUT): string {
  const chars = Array.from(text);
  if (chars.length <= n) return text;
  const head = Math.ceil((n - 1) / 2);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - (n - 1 - head)).join("")}`;
}

/** The site's mark: a 16 square with the host's first letter. */
export function SiteMark({ host }: { host: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-4 flex-none place-items-center bg-grey-3 text-lbl font-medium leading-none text-paper"
    >
      {Array.from(host)[0] ?? "?"}
    </span>
  );
}

const OPEN_STATES: readonly string[] = ["queued", "running", "waiting", "person"];

type Line = { key: string; verb: string; host: string | null; address: string; tail: string };

export function lineOf(round: RoundLive, note: string | null, halt: Halt = null): Line | null {
  if (note) return { key: `note:${note}`, verb: note, host: null, address: "", tail: "" };
  // A round that stands still (at its cap, or waiting for a person) says so, with no live square (TopLine).
  const still = haltOf(round, halt);
  if (still === "cap")
    return { key: "cap", verb: words.capStopped, host: null, address: "", tail: "" };
  if (still === "person")
    return { key: "person", verb: words.personStopped, host: null, address: "", tail: "" };
  if (round.step === null) return null;
  const verb = DOING[round.step];
  if ((round.step === "read" || round.step === "write") && round.now) {
    const { host, address, page } = round.now;
    return {
      key: `${round.step}:${host}${address}:${page}`,
      verb,
      host,
      address: address === "/" ? "" : cutMiddle(address),
      tail: words.page(page),
    };
  }
  const tail = doingTail(round);
  return { key: `${round.step}:${tail}`, verb, host: null, address: tail, tail: "" };
}

/** Holds a value so it changes at most once every `ms`; the newest wins. */
export function useAtMostEvery<T extends { key: string } | null>(value: T, ms = CHANGE_MS): T {
  const [shown, setShown] = useState(value);
  // The first line counts as a change: the next waits its 600 ms too.
  const last = useRef(Date.now());
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (value?.key === shown?.key) return;
    const left = last.current + ms - Date.now();
    const show = () => {
      last.current = Date.now();
      setShown(latest.current);
    };
    if (left <= 0) {
      show();
      return;
    }
    const t = setTimeout(show, left);
    return () => clearTimeout(t);
  }, [value, shown, ms]);
  return shown;
}

export function TopLine({
  round,
  note,
  halt = null,
  answer = null,
  canClose = false,
}: {
  round: RoundLive;
  note: string | null;
  halt?: Halt;
  /** Where the card the round waits on opens (Bugün, its item), while it waits for a person. */
  answer?: string | null;
  /** Only a role that may end a job is offered Turu kapat; the others see the stop and nothing to press. */
  canClose?: boolean;
}) {
  const [closing, setClosing] = useState(false);
  const [failed, setFailed] = useState<string | undefined>();
  const line = useAtMostEvery(lineOf(round, note, halt));
  if (!line) return null;
  // Waiting for a person is the one stopped state that needs you: yellow, still, and the move to answer it.
  const needsYou = line.key === "person" && answer !== null;
  return (
    <div
      data-live-top=""
      aria-live="polite"
      className="flex h-10 max-w-[560px] items-center gap-2 overflow-hidden border border-grey-3 bg-night px-3"
    >
      {line.key !== "cap" && line.key !== "person" && <Alive className="live-blink" />}
      {needsYou && <Alive />}
      <div key={line.key} className="live-swap flex min-w-0 items-center gap-2">
        <span className="flex-none text-num text-grey-6">{line.verb}</span>
        {line.host && (
          <>
            <SiteMark host={line.host} />
            <span className="flex-none truncate text-name text-paper">{line.host}</span>
          </>
        )}
        {line.address && (
          <span className="min-w-0 truncate text-num text-grey-6">{line.address}</span>
        )}
        {line.tail && (
          <span className="num ml-auto flex-none pl-2 text-num text-grey-6">{line.tail}</span>
        )}
        {needsYou && <span className="num flex-none text-num text-grey-6">{words.oneAsk}</span>}
      </div>
      {needsYou && <Button kind="main" size="S" label={words.answer} href={answer} />}
      {/* A round stopped at its own cap has one move: close the round (quiet, never yellow). A lift of the round's cap waits for a later contract list. */}
      {line.key === "cap" && canClose && OPEN_STATES.includes(round.state) && (
        <Button
          kind="quiet"
          size="S"
          label={words.closeRound}
          loading={closing}
          error={failed}
          onPress={() => {
            setClosing(true);
            setFailed(undefined);
            api.endJob(round.task_id).then(
              () => setClosing(false),
              () => {
                setClosing(false);
                setFailed(words.closeFailed);
              },
            );
          }}
        />
      )}
    </div>
  );
}
