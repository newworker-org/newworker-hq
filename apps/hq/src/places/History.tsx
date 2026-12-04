// Geçmiş (frame round 3, renderHist): the whole log of what the workers did, newest first, grouped
// by day in Europe/Istanbul (Bugün, Dün, then dates). A line is: time, agent, its team, what it
// did, and the Brain. The frame asks GET /api/live once a second (shell/liveFeed.tsx); this page
// shows what it got. GET /api/live cannot page backwards (it gives the newest 50, then only what
// is new), so the page shows what the feed kept: the newest KEEP steps. It says so when full.

import type { FailureCode } from "../api/client.js";
import { KEEP, type LiveStep, useLiveState } from "../shell/liveFeed.js";
import { Note, Page } from "../ui/bits.js";
import { Empty, Loading } from "../ui/states.js";
import { stepWords, teamWord, workerWord } from "../ui/words.js";

const ZONE = "Europe/Istanbul";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });
const clock = new Intl.DateTimeFormat("tr-TR", {
  timeZone: ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "14:02", in Istanbul time. */
export const stepClock = (moment: string) => clock.format(new Date(moment));

/** "Bugün", "Dün", or "26 Kasım Perşembe" (with the year when it is not this year). */
export function dayLabel(key: string, today: Date): string {
  const todayKey = dayKey.format(today);
  if (key === todayKey) return "Bugün";
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number);
  const before = new Date(
    Date.UTC(
      Number(todayKey.slice(0, 4)),
      Number(todayKey.slice(5, 7)) - 1,
      Number(todayKey.slice(8, 10)),
    ) - 86_400_000,
  );
  if (key === before.toISOString().slice(0, 10)) return "Dün";
  const at = new Date(Date.UTC(y, m - 1, d, 12));
  const year = y === Number(todayKey.slice(0, 4)) ? {} : { year: "numeric" as const };
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    weekday: "long",
    ...year,
  }).format(at);
}

/** The steps cut into days, newest day first, each day's steps newest first (by time, then seq). */
export function byDay(steps: readonly LiveStep[]): { key: string; steps: LiveStep[] }[] {
  const days = new Map<string, LiveStep[]>();
  const sorted = [...steps].sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq);
  for (const step of sorted) {
    const key = dayKey.format(new Date(step.at));
    days.set(key, [...(days.get(key) ?? []), step]);
  }
  return [...days].map(([key, list]) => ({ key, steps: list }));
}

function Line({ step }: { step: LiveStep }) {
  const team = teamWord(step.worker);
  const wrote = step.claims > 0;
  return (
    <li className="grid grid-cols-[52px_130px_minmax(0,1fr)_150px] gap-3 border-b border-grey-2 py-1.5 max-desk:grid-cols-[44px_minmax(0,1fr)]">
      <time dateTime={step.at} className="num text-grey-5">
        {stepClock(step.at)}
      </time>
      <span className="font-medium max-desk:col-start-2">
        {workerWord(step.worker)}
        {team && <span className="block font-normal text-grey-5">{team}</span>}
      </span>
      <span className="min-w-0 break-words max-desk:col-start-2">
        {stepWords(step.verb, step.target)}
        {wrote && <span className="num ml-2.5 text-grey-5">{`${step.claims} bilgi`}</span>}
        {step.state !== "ok" && <span className="num ml-2.5 text-grey-5">{step.state}</span>}
      </span>
      <span className="truncate text-grey-5 max-desk:col-start-2">{step.brain_name}</span>
    </li>
  );
}

/** What a failed ask says while the page keeps what it has and asks again. */
function failedLine(code: FailureCode, any: boolean): string {
  const first = code === "offline" ? "Çevrimdışısınız." : "HQ yanıt vermedi.";
  return any
    ? `${first} HQ'nun son gönderdiği satırlar gösteriliyor. Yeniden soruluyor.`
    : `${first} Yeniden soruluyor.`;
}

export function History() {
  const { steps, failed } = useLiveState();
  const today = new Date();
  return (
    <Page title="Geçmiş" quiet>
      <div className="max-w-[900px]">
        {failed !== null && failed !== "not_signed_in" && (
          <Note live>{failedLine(failed, (steps?.length ?? 0) > 0)}</Note>
        )}
        {steps === undefined ? (
          failed === null && <Loading />
        ) : steps.length === 0 ? (
          <Empty what="Şu anda çalışan bir şey yok. Bir iş başlayınca satırlar burada görünür." />
        ) : (
          <>
            <p className="lbl text-grey-5">Geçmiş · bütün işler</p>
            {byDay(steps).map((day) => (
              <section key={day.key}>
                <h2 className="mt-5 mb-1.5 font-medium text-grey-5">{dayLabel(day.key, today)}</h2>
                <ul>
                  {day.steps.map((step) => (
                    <Line key={step.seq} step={step} />
                  ))}
                </ul>
              </section>
            ))}
            {steps.length >= KEEP && (
              <p className="mt-5 text-grey-5">
                En yeni {KEEP} iş gösteriliyor. Daha eskileri bu sayfada tutulmuyor.
              </p>
            )}
          </>
        )}
      </div>
    </Page>
  );
}

export { EVERY_MS, KEEP, type LiveStep, takeAnswer } from "../shell/liveFeed.js";
