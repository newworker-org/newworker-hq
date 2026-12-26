// Çıktılar: the finished reports of the team (screens.md, 5d). A row opens the report.

import type { WorkOutputs } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { outputsQuery } from "../api.js";
import { at } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Named } from "../kit/Face.js";
import { Nothing } from "../kit/Panel.js";
import { type Column, Table } from "../kit/Table.js";
import { date } from "../say.js";
import { TeamFrame, useTeamKey } from "./TeamFrame.js";

type Output = WorkOutputs["rows"][number];

export function Outputs() {
  return <TeamFrame tab="outputs">{({ team }) => <List word={team.words.case} />}</TeamFrame>;
}

function List({ word }: { word: string }) {
  const key = useTeamKey();
  const outputs = useQuery(outputsQuery(key));
  return (
    <Ask of={outputs} rows={8}>
      {({ rows }) => (
        <div className="border border-grey-2 bg-grey-1">
          <Reports team={key} rows={rows} word={word} />
        </div>
      )}
    </Ask>
  );
}

/** Finished reports as rows. `short`: in a panel beside others, without heads and without what one reads later. */
export function Reports({
  team,
  rows,
  word = "Dosya",
  short = false,
}: {
  team: string;
  rows: Output[];
  word?: string;
  short?: boolean;
}) {
  const all: Column<Output>[] = [
    {
      key: "about",
      head: word,
      cell: (row) => <Named face={row.about} size="list" under={row.about.sector} />,
      wide: "w-60",
    },
    {
      key: "verdict",
      head: "Sonuç",
      cell: (row) => <span title={row.verdict ?? undefined}>{row.verdict}</span>,
      extra: true,
    },
    {
      key: "held",
      head: "Doğrulanan",
      cell: (row) => (
        <span className="tabular-nums" title={`${row.claims} bulgudan ${row.held} tanesi`}>
          {row.held} <span className="text-grey-5">/ {row.claims}</span>
        </span>
      ),
      wide: "w-28",
      right: true,
      phone: true,
    },
    {
      key: "decision",
      head: "Karar",
      cell: (row) =>
        row.decision ?? (
          <span className="text-grey-5">{short ? "Karar verilmedi" : "Verilmedi"}</span>
        ),
      wide: "w-40",
    },
    {
      key: "at",
      head: "Tarih",
      cell: (row) => date(row.at),
      wide: "w-28",
      right: true,
      phone: short,
    },
  ];
  if (rows.length === 0) return <Nothing line="Henüz biten bir rapor yok." />;
  return (
    <Table
      label="Raporlar"
      headless={short}
      rows={rows}
      columns={short ? all.filter((one) => one.key !== "held") : all}
      keyOf={(row) => String(row.about.no)}
      to={(row) => ({ to: at.case(team, row.about.no, "rapor"), label: row.title })}
      tall
    />
  );
}
