// Live: every step the workers write, newest first, as the preview shows it (design/, v5).
// The frame asks GET /api/live once a second (shell/liveFeed.tsx); this page shows what it got.

import type { FailureCode } from "../api/client.js";
import { type LiveStep, useLiveState } from "../shell/liveFeed.js";
import { Note, Page } from "../ui/bits.js";
import { stepTime } from "../ui/dates.js";
import { stepCost } from "../ui/money.js";
import { Empty, Loading } from "../ui/states.js";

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
  const { steps, failed } = useLiveState();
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

export { EVERY_MS, KEEP, type LiveStep, takeAnswer } from "../shell/liveFeed.js";
