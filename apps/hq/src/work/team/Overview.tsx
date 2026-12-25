// A team's first page: does its line of work flow, and where does it stand still? (screens.md, 5a)

import type { WorkStage } from "@hq/contracts";
import { at, L } from "../go.js";
import { Panel } from "../kit/Panel.js";
import { RunRows } from "../kit/Runs.js";
import { Bar } from "../kit/Say.js";
import { Waiting } from "../kit/Waiting.js";
import { usdOf } from "../say.js";
import { TeamFrame, useTeamKey } from "./TeamFrame.js";

export function Overview() {
  const key = useTeamKey();
  return (
    <TeamFrame tab="home">
      {({ stages, waits, runs, month }) => (
        <>
          <Panel
            title="Süreç"
            side={
              <span className="lbl-plain text-grey-5">
                Bu ay {month.files}
                {month.filesPlanned !== null && ` / ${month.filesPlanned}`} dosya,{" "}
                {month.limitUsd === null
                  ? usdOf(month.costUsd, month.costUsd)
                  : usdOf(month.costUsd, month.limitUsd)}
              </span>
            }
          >
            <ol className="grid grid-flow-col auto-cols-fr max-bar:grid-flow-row max-bar:grid-cols-3 max-rail:grid-cols-1">
              {stages.map((stage) => (
                <Stage key={stage.key} stage={stage} team={key} />
              ))}
            </ol>
          </Panel>
          <div className="grid grid-cols-2 items-start gap-6 max-bar:grid-cols-1">
            <Panel title="Sizi bekleyenler" count={waits.length || undefined}>
              <Waiting asks={waits} team={false} short />
            </Panel>
            <Panel title="Süren çalışmalar" link={{ to: at.runs(key), label: "Tüm çalışmalar" }}>
              <RunRows runs={runs} empty="Şu anda çalışan bir iş yok." short />
            </Panel>
          </div>
        </>
      )}
    </TeamFrame>
  );
}

/** One stage: how many stand in it now, and how many of those that came this month went on. */
function Stage({ stage, team }: { stage: WorkStage; team: string }) {
  return (
    <li className="relative grid content-start gap-3 border-r border-grey-2 p-4 last:border-r-0 hov:bg-grey-2 max-bar:border-b">
      <L
        to={at.cases(team)}
        search={{ asama: stage.key }}
        label={`${stage.name}: ${stage.now}`}
        className="grid gap-1 -outline-offset-2 after:absolute after:inset-0"
      >
        <span className="truncate text-grey-6">{stage.name}</span>
        <span className="text-title font-medium text-paper tabular-nums">{stage.now}</span>
      </L>
      <span className="grid gap-1.5" title={stage.does}>
        <Bar value={stage.passed} of={stage.seen} />
        <span className="lbl-plain text-grey-5">
          {stage.seen === 0 ? "Bu ay gelen yok" : `${stage.seen} geldi, ${stage.passed} geçti`}
        </span>
      </span>
    </li>
  );
}
