// Live: every step the workers write, newest first, as the preview shows it (design/, v5).
// The page asks GET /api/live once a second with the cursor it got (events.md, "Live").

import type { liveStep } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { doorQuery, monthQuery } from "../api/queries.js";
import { Note, Page } from "../ui/bits.js";
import { stepTime } from "../ui/dates.js";
import { stepCost } from "../ui/money.js";
import { Empty, Loading } from "../ui/states.js";

export type LiveStep = z.infer<typeof liveStep>;

/** How often the page asks for new steps. */
export const EVERY_MS = 1000;
/** The most steps the page keeps: the newest ones. Older ones fall off the end. */
export const KEEP = 200;

export type LiveState = {
  /** Newest first. Undefined until the first answer. */
  steps: readonly LiveStep[] | undefined;
  /** Why the last ask failed, or null. The steps from before stay. */
  failed: FailureCode | null;
};

/** What the page keeps: the steps, newest first, and the lowest seq it takes from now on. */
export type LiveList = { steps: readonly LiveStep[]; floor: number };

/** The steps of one answer, each once, newest first, at most "keep" of them. */
function newestFirst(steps: readonly LiveStep[], keep: number): LiveStep[] {
  const unique = new Map(steps.map((s) => [s.seq, s]));
  return [...unique.values()].sort((a, b) => b.seq - a.seq).slice(0, keep);
}

/**
 * Takes one answer of /api/live. "sent" is the cursor the page asked with, null the first time.
 * Answers the new list, and whether it holds a step the page did not have before.
 *
 * - The first answer starts the list. It is not new: the top bar asked for the month on load.
 * - An answer whose cursor is below the one sent comes from a database made again, or restored
 *   from a backup: its steps replace the list, and that counts as new.
 * - Any other answer adds the steps the page does not have, by seq. The service sends up to
 *   500 numbers behind the cursor again, so only steps above the first answer's oldest are
 *   taken: the list never fills in older steps under the ones it opened with. A step saved a
 *   moment late still comes in, because it is never that far behind. Once the list is full, a
 *   step older than every kept one is dropped too, so a step that fell off the end stays off.
 */
export function takeAnswer(
  list: LiveList | null,
  sent: string | null,
  reply: { steps: readonly LiveStep[]; cursor: string },
  keep = KEEP,
): { list: LiveList; fresh: boolean } {
  const reset = list !== null && sent !== null && BigInt(reply.cursor) < BigInt(sent);
  if (list === null || reset) {
    const steps = newestFirst(reply.steps, keep);
    return { list: { steps, floor: steps.at(-1)?.seq ?? Number(reply.cursor) }, fresh: reset };
  }
  const have = new Set(list.steps.map((s) => s.seq));
  const full = list.steps.length >= keep;
  const lowest = Math.max(list.floor, full ? (list.steps.at(-1)?.seq ?? 0) : 0);
  const fresh = reply.steps.filter((s) => !have.has(s.seq) && s.seq > lowest);
  if (fresh.length === 0) return { list, fresh: false };
  return {
    list: { steps: newestFirst([...list.steps, ...fresh], keep), floor: list.floor },
    fresh: true,
  };
}

/**
 * Asks for new steps every second while the tab is in view, and not at all while it is hidden.
 * "Not signed in" shuts the door: the gate shows the sign-in screen. Any other failure keeps
 * the steps the page has, says so, and the page asks again a second later.
 */
export function useLive(): LiveState {
  const queries = useQueryClient();
  const [state, setState] = useState<LiveState>({ steps: undefined, failed: null });

  useEffect(() => {
    let cursor: string | null = null;
    let list: LiveList | null = null;
    let stopped = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const later = () => {
      clearTimeout(timer);
      if (!stopped && !document.hidden) timer = setTimeout(ask, EVERY_MS);
    };
    async function ask() {
      if (stopped || asking || document.hidden) return;
      asking = true;
      try {
        const sent = cursor;
        const reply = await api.live(sent);
        if (stopped) return;
        cursor = reply.cursor;
        const taken = takeAnswer(list, sent, reply);
        list = taken.list;
        // A new step may have cost money: the top bar asks for the month again.
        if (taken.fresh) void queries.invalidateQueries({ queryKey: monthQuery.queryKey });
        setState({ steps: list.steps, failed: null });
      } catch (error) {
        if (stopped) return;
        const code = failureCode(error);
        if (code === "not_signed_in") {
          stopped = true;
          queries.setQueryData(doorQuery.queryKey, false);
          return;
        }
        setState((last) => ({ steps: last.steps, failed: code }));
      } finally {
        asking = false;
      }
      later();
    }
    const seen = () => {
      if (document.hidden) clearTimeout(timer);
      else void ask();
    };

    document.addEventListener("visibilitychange", seen);
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [queries]);

  return state;
}

const head = "lbl h-row px-[7px] text-left font-medium text-grey-5 first:pl-pad last:pr-pad";
const cell = "h-9 px-[7px] first:pl-pad last:pr-pad";

/** What a step did: its verb and what it worked on, or the model when it names nothing. */
function what(step: LiveStep): string {
  const on = step.target ?? step.model;
  return on ? `${step.verb} ${on}` : step.verb;
}

function Row({ step, now }: { step: LiveStep; now: Date }) {
  const wrote = step.claims > 0;
  return (
    <tr className="border-t border-grey-2">
      <td className={cell}>
        <i
          aria-hidden="true"
          className={`block size-square border ${wrote ? "border-paper bg-paper" : "border-grey-5"}`}
        />
      </td>
      <td className={`num whitespace-nowrap text-grey-6 ${cell}`}>{stepTime(step.at, now)}</td>
      <td className={`truncate font-medium ${cell}`}>{step.brain_name}</td>
      <td className={`truncate text-grey-6 ${cell}`}>{step.worker}</td>
      <td className={`truncate text-grey-6 ${cell}`}>
        {what(step)}
        {wrote && (
          <span className="num ml-2.5 text-grey-5">
            {step.claims === 1 ? "1 claim" : `${step.claims} claims`}
          </span>
        )}
        {step.state !== "ok" && <span className="num ml-2.5 text-grey-5">{step.state}</span>}
      </td>
      <td className={`num whitespace-nowrap text-right text-grey-6 ${cell}`}>
        {stepCost(step.cost_usd)}
      </td>
    </tr>
  );
}

function Steps({ steps }: { steps: readonly LiveStep[] }) {
  const now = new Date();
  return (
    <div className="overflow-x-auto border border-grey-2 bg-night [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]">
      <table className="w-full min-w-[720px] table-fixed">
        <colgroup>
          <col className="w-[30px]" />
          <col className="w-[90px]" />
          <col className="w-[22%]" />
          <col className="w-[126px]" />
          <col />
          <col className="w-[96px]" />
        </colgroup>
        <thead>
          <tr>
            <td />
            {["TIME", "BRAIN", "WORKER", "STEP"].map((name) => (
              <th key={name} scope="col" className={head}>
                {name}
              </th>
            ))}
            <th scope="col" className={`${head} text-right`}>
              COST
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => (
            <Row key={step.seq} step={step} now={now} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a failed ask says while the page keeps what it has and asks again. */
function failedLine(code: FailureCode, any: boolean): string {
  const first = code === "offline" ? "Çevrimdışısınız." : "HQ yanıt vermedi.";
  return any
    ? `${first} HQ'nun son gönderdiği satırlar gösteriliyor. Yeniden soruluyor.`
    : `${first} Yeniden soruluyor.`;
}

export function Live() {
  const { steps, failed } = useLive();
  return (
    <Page title="Live">
      {failed !== null && failed !== "not_signed_in" && (
        <Note live>{failedLine(failed, (steps?.length ?? 0) > 0)}</Note>
      )}
      {steps === undefined ? (
        failed === null && <Loading />
      ) : steps.length === 0 ? (
        <Empty what="Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür." />
      ) : (
        <Steps steps={steps} />
      )}
    </Page>
  );
}
