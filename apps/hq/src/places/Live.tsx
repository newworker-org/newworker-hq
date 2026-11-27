// Live: every step the workers write, newest first, as the preview shows it (design/, v5).
// The page asks GET /api/live once a second with the cursor it got (events.md, "Live").

import type { liveStep } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { doorQuery, monthQuery } from "../api/queries.js";
import { Note, Page, Waiting } from "../ui/bits.js";
import { stepTime } from "../ui/dates.js";
import { stepCost } from "../ui/money.js";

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

/**
 * Adds the steps of one answer to the ones kept. A step already kept is dropped by its seq: the
 * service sends a short way behind the cursor again. Once the list is full, a step older than
 * every kept one is dropped too, so a step that fell off the end never comes back.
 * Answers the new list, newest first, and whether anything in it is new.
 */
export function addSteps(
  kept: readonly LiveStep[],
  got: readonly LiveStep[],
  keep = KEEP,
): { steps: readonly LiveStep[]; fresh: boolean } {
  const have = new Set(kept.map((s) => s.seq));
  const oldest = kept.length >= keep ? (kept.at(-1)?.seq ?? 0) : 0;
  const fresh = got.filter((s) => !have.has(s.seq) && s.seq > oldest);
  if (fresh.length === 0) return { steps: kept, fresh: false };
  const unique = new Map(fresh.map((s) => [s.seq, s]));
  const steps = [...kept, ...unique.values()].sort((a, b) => b.seq - a.seq).slice(0, keep);
  return { steps, fresh: true };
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
    let kept: readonly LiveStep[] = [];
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
        const reply = await api.live(cursor);
        if (stopped) return;
        cursor = reply.cursor;
        const added = addSteps(kept, reply.steps);
        kept = added.steps;
        // A new step may have cost money: the top bar asks for the month again.
        if (added.fresh) void queries.invalidateQueries({ queryKey: monthQuery.queryKey });
        setState({ steps: kept, failed: null });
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

const head = "lbl h-row px-[7px] text-left font-medium text-label first:pl-pad last:pr-pad";
const cell = "h-9 px-[7px] first:pl-pad last:pr-pad";

/** What a step did: its verb and what it worked on, or the model when it names nothing. */
function what(step: LiveStep): string {
  const on = step.target ?? step.model;
  return on ? `${step.verb} ${on}` : step.verb;
}

function Row({ step, now }: { step: LiveStep; now: Date }) {
  const wrote = step.claims > 0;
  return (
    <tr className="border-t border-line">
      <td className={cell}>
        <i
          aria-hidden="true"
          className={`block size-square border ${wrote ? "border-text bg-text" : "border-quiet"}`}
        />
      </td>
      <td className={`num whitespace-nowrap text-quiet ${cell}`}>{stepTime(step.at, now)}</td>
      <td className={`truncate font-semibold ${cell}`}>{step.brain_name}</td>
      <td className={`truncate text-quiet ${cell}`}>{step.worker}</td>
      <td className={`truncate text-quiet ${cell}`}>
        {what(step)}
        {wrote && (
          <span className="num ml-2.5 text-label">
            {step.claims === 1 ? "1 claim" : `${step.claims} claims`}
          </span>
        )}
        {step.state !== "ok" && <span className="num ml-2.5 text-label">{step.state}</span>}
      </td>
      <td className={`num whitespace-nowrap text-right text-quiet ${cell}`}>
        {stepCost(step.cost_usd)}
      </td>
    </tr>
  );
}

function Steps({ steps }: { steps: readonly LiveStep[] }) {
  const now = new Date();
  return (
    <div className="overflow-x-auto border border-line bg-panel [scrollbar-color:var(--color-line)_transparent] [scrollbar-width:thin]">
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
  const first = code === "offline" ? "You are offline." : "The HQ did not answer.";
  return any
    ? `${first} Showing the last steps the HQ sent. Asking again.`
    : `${first} Asking again.`;
}

export function Live() {
  const { steps, failed } = useLive();
  return (
    <Page title="Live">
      {failed !== null && failed !== "not_signed_in" && (
        <Note live>{failedLine(failed, (steps?.length ?? 0) > 0)}</Note>
      )}
      {steps === undefined ? (
        failed === null && <Waiting />
      ) : steps.length === 0 ? (
        <Note>Nothing is running.</Note>
      ) : (
        <Steps steps={steps} />
      )}
    </Page>
  );
}
