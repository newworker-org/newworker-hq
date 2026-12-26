// The stages and gates of a run, one table's worth of rows. A gate is thinner and carries a sign; a stage says who
// worked and what it cost. Either opens in place.

import type { WorkRun, WorkRunStage } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { stepsQuery } from "../api.js";
import { Ask } from "../kit/Ask.js";
import { Fold } from "../kit/Fold.js";
import { Nothing } from "../kit/Panel.js";
import { Glyph, type Tone, Word } from "../kit/Say.js";
import { clock, count, lasted, usd } from "../say.js";

const STATE: Record<WorkRunStage["state"], [string, Tone]> = {
  done: ["Bitti", "plain"],
  running: ["Çalışıyor", "live"],
  asks: ["Size soruyor", "waits"],
  ahead: ["Sırada", "quiet"],
  failed: ["Hata verdi", "bad"],
  skipped: ["Atlandı", "quiet"],
  stopped: ["Durdu", "bad"],
};
const SIGN = {
  done: ["yes", "good", "Geçti"],
  asks: ["dash", "waits", "Size soruyor"],
  stopped: ["no", "bad", "Geçemedi"],
  failed: ["no", "bad", "Geçemedi"],
  running: ["dash", "live", "Bakılıyor"],
  ahead: ["dash", "quiet", "Sırada"],
  skipped: ["dash", "quiet", "Tutmadı, sürdü"],
} as const;
const WAVED = ["waved", "plain", "Kişi onayıyla geçti"] as const;

// One grid for the head, the stages and the gates, so every text starts on the same line.
const GRID =
  "grid grid-cols-[150px_minmax(0,1fr)_56px_56px_64px_64px] gap-x-3 max-bar:grid-cols-[130px_minmax(0,1fr)_64px] max-rail:grid-cols-[minmax(0,1fr)_64px]";
const COLS = `${GRID} items-baseline`;
const NUMBER = "num text-right text-grey-6 tabular-nums";

export function Stages({ run, team }: { run: WorkRun; team: string }) {
  return (
    <div>
      <div className={`lbl-plain border-b border-grey-2 py-2 pr-10.5 pl-4 text-grey-5 ${COLS}`}>
        <span>Aşama</span>
        <span className="max-rail:hidden">Ne çıktı</span>
        <span className="text-right max-bar:hidden">Çağrı</span>
        <span className="text-right max-bar:hidden">Sayfa</span>
        <span className="text-right max-bar:hidden">Süre</span>
        <span className="text-right">Maliyet</span>
      </div>
      {run.stages.map((stage) =>
        stage.kind === "gate" ? (
          <Gate key={stage.key} stage={stage} />
        ) : (
          <Work key={stage.key} stage={stage} run={run} team={team} />
        ),
      )}
    </div>
  );
}

function Gate({ stage }: { stage: WorkRunStage }) {
  const [name, tone, word] = stage.waved ? WAVED : SIGN[stage.state];
  return (
    <Fold
      label={`Kapı: ${stage.name}, ${word}`}
      className={`${GRID} items-center`}
      head={
        <>
          <span className="flex min-w-0 items-center gap-2">
            <Glyph name={name} tone={tone} />
            <span className="truncate text-grey-6">{stage.name}</span>
          </span>
          <span
            className="col-span-5 truncate text-grey-5 max-bar:col-span-2"
            title={stage.line ?? undefined}
          >
            {stage.waved && <span className="text-grey-7">{word}. </span>}
            {stage.line ?? word}
          </span>
        </>
      }
    >
      {() =>
        stage.checks.length === 0 ? (
          <p className="text-grey-5">Bu kapının denetimi yazılmadı.</p>
        ) : (
          <ul className="grid gap-2">
            {stage.checks.map((check) => (
              <li key={check.text} className="grid grid-cols-[14px_minmax(0,1fr)_auto] gap-x-3">
                <span className="relative top-0.5">
                  <Glyph
                    name={check.ok === null ? "dash" : check.ok ? "yes" : "no"}
                    tone={check.ok === null ? "quiet" : check.ok ? "good" : "bad"}
                  />
                  <span className="sr-only">
                    {check.ok === null ? "Henüz bakılmadı" : check.ok ? "Tamam" : "Eksik"}
                  </span>
                </span>
                <span className="text-grey-7">{check.text}</span>
                <span
                  className="max-w-60 truncate text-right text-grey-5"
                  title={check.value ?? ""}
                >
                  {check.value}
                </span>
              </li>
            ))}
          </ul>
        )
      }
    </Fold>
  );
}

function Work({ stage, run, team }: { stage: WorkRunStage; run: WorkRun; team: string }) {
  const [word, tone] = STATE[stage.state];
  const done = stage.state !== "ahead" && stage.state !== "skipped";
  return (
    <Fold
      label={`Aşama: ${stage.name}, ${word}`}
      className={COLS}
      head={
        <>
          <span className="grid min-w-0">
            <span className="truncate font-medium text-paper">{stage.name}</span>
            <span className="lbl-plain truncate text-grey-5">
              {stage.agents.join(", ") || "Kural"}
            </span>
          </span>
          <span className="min-w-0 max-rail:hidden">
            {stage.state !== "done" && (
              <span className="mr-2">
                <Word tone={tone}>{word}</Word>
              </span>
            )}
            <span className="text-grey-6">{stage.line}</span>
          </span>
          <span className={`${NUMBER} max-bar:hidden`}>{done && count(stage.calls)}</span>
          <span className={`${NUMBER} max-bar:hidden`}>{done && count(stage.pages)}</span>
          <span className={`${NUMBER} max-bar:hidden`}>
            {stage.ms !== null && lasted(stage.ms)}
          </span>
          <span className={NUMBER}>{done && usd(stage.costUsd)}</span>
        </>
      }
    >
      {() => <Steps team={team} run={run.id} stage={stage} />}
    </Fold>
  );
}

function Steps({ team, run, stage }: { team: string; run: string; stage: WorkRunStage }) {
  const steps = useQuery({
    ...stepsQuery(team, run, stage.key),
    refetchInterval: stage.state === "running" ? 5000 : false,
  });
  return (
    <Ask of={steps} rows={3}>
      {({ steps: list }) =>
        list.length === 0 ? (
          <Nothing line="Bu aşamada henüz bir adım yok." />
        ) : (
          <ol className="grid gap-1.5">
            {list.map((step) => (
              <li
                key={step.n}
                className="grid grid-cols-[44px_110px_minmax(0,1fr)_64px] gap-x-3 max-rail:grid-cols-[44px_minmax(0,1fr)]"
              >
                <span className="num text-grey-5">{clock(step.at)}</span>
                <span className="truncate text-grey-5 max-rail:hidden">{step.who}</span>
                <span className="min-w-0 break-words text-grey-7">
                  {step.state !== "ok" && (
                    <span className="mr-2">
                      <Word tone={step.state === "failed" ? "bad" : "quiet"}>
                        {step.state === "failed" ? "Olmadı" : "Atlandı"}
                      </Word>
                    </span>
                  )}
                  {step.line}
                  {step.address && (
                    <a
                      href={step.address}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="lbl-plain block truncate text-grey-5 underline underline-offset-3 hov:text-paper"
                    >
                      {step.address}
                    </a>
                  )}
                </span>
                <span className={`${NUMBER} max-rail:hidden`}>
                  {step.ms !== null && lasted(step.ms)}
                </span>
              </li>
            ))}
          </ol>
        )
      }
    </Ask>
  );
}
