// The team's cases (its own word for them): which one next? (screens.md, 5b)

import type { WorkCaseRow, WorkCases } from "@hq/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { casesQuery } from "../api.js";
import { at, useGo, useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Named } from "../kit/Face.js";
import { FilterMenus, Filters } from "../kit/Filters.js";
import { Nothing } from "../kit/Panel.js";
import { Bar, Word } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { count, date } from "../say.js";
import { W } from "../words.js";
import { TeamFrame, useTeamKey } from "./TeamFrame.js";

export function Cases() {
  return <TeamFrame tab="cases">{({ team }) => <List words={team.words} />}</TeamFrame>;
}

function List({ words }: { words: { case: string; cases: string } }) {
  const key = useTeamKey();
  const go = useGo();
  const search = useSearch();
  const { asama: stage, sonuc: outcome, sektor: sector, ara: q, sayfa: page } = search;
  const cases = useQuery({
    ...casesQuery(key, { stage, outcome, sector, q, page }),
    placeholderData: keepPreviousData,
  });
  const [typed, setTyped] = useState(q ?? "");
  // The list is asked for once the hand rests, and the words stand in the address.
  useEffect(() => {
    const next = typed.trim() || undefined;
    if (next === q) return;
    const timer = setTimeout(() => go.ask({ ara: next, sayfa: undefined }), 250);
    return () => clearTimeout(timer);
  }, [typed, q, go]);
  const columns: Column<WorkCaseRow>[] = [
    {
      key: "name",
      head: words.case,
      cell: (row) => <Named face={row} size="list" under={row.sector} />,
      wide: "w-64",
    },
    {
      key: "stage",
      head: "Aşama",
      cell: (row) => <Word tone={row.asks ? "waits" : "plain"}>{row.stage.name}</Word>,
      wide: "w-44",
      phone: true,
    },
    {
      key: "score",
      head: W.score,
      cell: ({ score }) => (score ? <Score score={score} /> : <Word>–</Word>),
      wide: "w-36",
    },
    {
      key: "evidence",
      head: "Kanıt",
      cell: ({ evidence }) =>
        evidence ? (
          <span title={`Gerekli ${evidence.required} yerden ${evidence.read} tanesi okundu`}>
            {W.evidence[evidence.level]}{" "}
            <span className="text-grey-5 tabular-nums">
              {evidence.read} / {evidence.required}
            </span>
          </span>
        ) : (
          <Word>–</Word>
        ),
      wide: "w-32",
      extra: true,
    },
    {
      key: "line",
      head: "En güçlü neden",
      cell: (row) => <span title={row.line ?? undefined}>{row.line ?? ""}</span>,
      extra: true,
    },
    {
      key: "at",
      head: "Son bakış",
      cell: (row) => (row.lookedAt ? date(row.lookedAt) : ""),
      wide: "w-26",
      right: true,
    },
  ];
  return (
    <Ask of={cases} rows={10}>
      {({ rows, total, facets, page: now, pageSize }) => (
        <div className="flex items-start gap-8">
          <Filters groups={groupsOf(facets)} />
          <div className="grid min-w-0 flex-1 gap-3">
            <FilterMenus groups={groupsOf(facets)} />
            <div className="flex items-end justify-between gap-4">
              <Field
                label={`${words.case} arayın`}
                hideLabel
                icon="search"
                example={`${words.case} arayın`}
                value={typed}
                onChange={setTyped}
                className="w-72"
              />
              <span className="lbl-plain text-grey-5">
                {count(total)} {words.case.toLocaleLowerCase("tr")}
              </span>
            </div>
            <div className="border border-grey-2 bg-grey-1">
              {rows.length === 0 ? (
                <Nothing line="Bu filtrelerle bir sonuç yok.">
                  <Button
                    label="Filtreleri kaldır"
                    onPress={() => {
                      setTyped("");
                      go.to(at.cases(key));
                    }}
                  />
                </Nothing>
              ) : (
                <Table
                  label={words.cases}
                  rows={rows}
                  columns={columns}
                  keyOf={(row) => String(row.no)}
                  to={(row) => ({ to: at.case(key, row.no), label: row.name })}
                  tall
                />
              )}
            </div>
            {total > pageSize && (
              <div className="flex items-center justify-end gap-3">
                <span className="lbl-plain text-grey-5">
                  {(now - 1) * pageSize + 1} ile {Math.min(now * pageSize, total)} arası
                </span>
                <Button
                  label="Önceki"
                  closed={now <= 1}
                  onPress={() => go.ask({ sayfa: String(now - 1) })}
                />
                <Button
                  label="Sonraki"
                  closed={now * pageSize >= total}
                  onPress={() => go.ask({ sayfa: String(now + 1) })}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </Ask>
  );
}

const groupsOf = (facets: WorkCases["facets"]) => [
  { ask: "asama", name: "Aşama", facet: facets.stage },
  { ask: "sonuc", name: "Sonuç", facet: facets.outcome },
  { ask: "sektor", name: "Sektör", facet: facets.sector, most: 6 },
];

/** "78 / 65": the points and the line they had to reach, with the bar. */
export function Score({ score }: { score: { value: number; possible: number; line: number } }) {
  return (
    <span className="grid gap-1.5 pr-6" title={`Sınır ${score.line}, en çok ${score.possible}`}>
      <span className="tabular-nums">
        <span className="font-medium text-paper">{score.value}</span>
        <span className="text-grey-5"> / sınır {score.line}</span>
      </span>
      <Bar
        value={score.value}
        of={100}
        line={score.line}
        tone={score.value >= score.line ? "live" : "plain"}
      />
    </span>
  );
}
