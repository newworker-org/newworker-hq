// Runs as rows: the state in a word, the stage it stands in, its time and its money.

import type { WorkRunRow } from "@hq/contracts";
import { at } from "../go.js";
import { lasted, usd, when } from "../say.js";
import { W } from "../words.js";
import { Named } from "./Face.js";
import { Nothing } from "./Panel.js";
import { type Tone, Word } from "./Say.js";
import { type Column, Table } from "./Table.js";

export const RUN_TONE: Record<WorkRunRow["state"], Tone> = {
  waiting: "quiet",
  running: "live",
  asks: "waits",
  done: "good",
  stopped: "plain",
  failed: "bad",
};

/** "Çalışıyor · Denetim 5 / 9" */
export function RunState({ run }: { run: WorkRunRow }) {
  const moves = run.state === "running" || run.state === "waiting" || run.state === "asks";
  return (
    <span>
      <Word tone={RUN_TONE[run.state]}>{W.run[run.state]}</Word>
      {moves && (
        <span className="text-grey-5">
          {" "}
          · {run.stage.name} {run.stage.n} / {run.stage.of}
        </span>
      )}
    </span>
  );
}

export function RunRows({
  runs,
  empty,
  short = false,
}: {
  runs: WorkRunRow[];
  empty: string;
  /** In a panel beside others: fewer columns, no heads. */
  short?: boolean;
}) {
  if (runs.length === 0) return <Nothing line={empty} />;
  const about: Column<WorkRunRow> = {
    key: "about",
    head: "Konu",
    cell: (run) =>
      run.about ? <Named face={run.about} /> : <span className="text-paper">{run.goal}</span>,
    wide: undefined,
  };
  const state: Column<WorkRunRow> = {
    key: "state",
    head: "Durum",
    cell: (run) => (
      <span title={run.line ?? undefined}>
        <RunState run={run} />
      </span>
    ),
    wide: short ? "w-52" : "w-56 max-rail:w-40",
    phone: true,
  };
  const money: Column<WorkRunRow> = {
    key: "money",
    head: "Harcama",
    cell: (run) => (
      <span className="tabular-nums">
        {usd(run.costUsd)} <span className="text-grey-5">/ {usd(run.limitUsd)}</span>
      </span>
    ),
    wide: "w-32",
    right: true,
  };
  const columns: Column<WorkRunRow>[] = short
    ? [about, state, money]
    : [
        { ...about },
        { key: "no", head: "No", cell: (run) => run.no, wide: "w-12", extra: true },
        { key: "goal", head: "İstenen", cell: (run) => run.goal, wide: "w-24", extra: true },
        state,
        {
          key: "at",
          head: "Başladı",
          cell: (run) => (run.startedAt ? when(run.startedAt) : "Sırada"),
          wide: "w-28",
        },
        {
          key: "ms",
          head: "Süre",
          cell: (run) => (run.ms === null ? "" : lasted(run.ms)),
          wide: "w-20",
          right: true,
          extra: true,
        },
        money,
        { key: "by", head: "Başlatan", cell: (run) => run.by, wide: "w-32", extra: true },
      ];
  return (
    <Table
      label="Çalışmalar"
      rows={runs}
      columns={columns}
      keyOf={(run) => run.id}
      to={(run) => ({
        to: at.run(run.team, run.id),
        label: `Çalışma ${run.no}, ${run.about?.name ?? run.goal}`,
      })}
      headless={short}
    />
  );
}
