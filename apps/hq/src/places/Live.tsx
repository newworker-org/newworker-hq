// Live: every step the workers write, newest first, as the preview shows it (design/, v5).
// The frame asks GET /api/live once a second (shell/liveFeed.tsx); this page shows what it got.

import { useQuery } from "@tanstack/react-query";
import type { FailureCode } from "../api/client.js";
import { meQuery } from "../api/queries.js";
import { type LiveStep, useLiveState } from "../shell/liveFeed.js";
import { costWord, hhmm, stepLine } from "../shell/stepLine.js";
import { Note, Page } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { Empty, Loading } from "../ui/states.js";
import { workerWord } from "../ui/words.js";

/** The roles that see money (events.md, "Money", rule 7). */
const MONEY_ROLES: readonly string[] = ["founder", "engineer"];

/** The name of a step's day: "Bugün", "Dün", else "3 Ara". */
export function dayHead(moment: string, now: Date): string {
  const at = new Date(moment);
  if (at.toDateString() === now.toDateString()) return "Bugün";
  const before = new Date(now);
  before.setDate(before.getDate() - 1);
  return at.toDateString() === before.toDateString() ? "Dün" : trDay(moment);
}

/** The steps (newest first) in runs of one day, each run under its head. */
export function byDay(steps: readonly LiveStep[], now: Date): { day: string; steps: LiveStep[] }[] {
  const days: { day: string; steps: LiveStep[] }[] = [];
  for (const step of steps) {
    const day = dayHead(step.at, now);
    const last = days.at(-1);
    if (last?.day === day) last.steps.push(step);
    else days.push({ day, steps: [step] });
  }
  return days;
}

function Row({ step, money }: { step: LiveStep; money: boolean }) {
  const cost = money && step.cost_usd !== null ? costWord(step.cost_usd) : "";
  return (
    <li
      data-live-step=""
      className={`grid h-9 items-center gap-4 border-t border-grey-2 px-pad first:border-t-0 ${
        money
          ? "grid-cols-[56px_minmax(0,1fr)_minmax(0,22%)_72px]"
          : "grid-cols-[56px_minmax(0,1fr)_minmax(0,22%)]"
      }`}
    >
      <span className="num whitespace-nowrap text-grey-5">{hhmm(step.at)}</span>
      <span className="truncate">
        <span className="font-medium">{stepLine(step)}</span>
        <span className="ml-3 text-grey-5">{workerWord(step.worker)}</span>
      </span>
      <span className="truncate text-grey-6">{step.brain_name}</span>
      {money && <span className="num whitespace-nowrap text-right text-grey-6">{cost}</span>}
    </li>
  );
}

function Steps({ steps, money }: { steps: readonly LiveStep[]; money: boolean }) {
  const days = byDay(steps, new Date());
  return (
    <div className="grid gap-6">
      {days.map(({ day, steps: list }) => (
        <section key={day} aria-label={day} className="grid gap-2">
          <h2 className="px-pad font-medium text-grey-5">{day}</h2>
          <ol className="border border-grey-2 bg-night">
            {list.map((step) => (
              <Row key={step.seq} step={step} money={money} />
            ))}
          </ol>
        </section>
      ))}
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
  const role = useQuery(meQuery).data?.person.role;
  const money = role !== undefined && MONEY_ROLES.includes(role);
  return (
    <Page title="Geçmiş">
      {failed !== null && failed !== "not_signed_in" && (
        <Note live>{failedLine(failed, (steps?.length ?? 0) > 0)}</Note>
      )}
      {steps === undefined ? (
        failed === null && <Loading />
      ) : steps.length === 0 ? (
        <Empty what="Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür." />
      ) : (
        <Steps steps={steps} money={money} />
      )}
    </Page>
  );
}

export { EVERY_MS, KEEP, type LiveStep, takeAnswer } from "../shell/liveFeed.js";
