// Sonuçlar: what both sides agreed to measure, where each began, where it should be and where it is now; then the hours
// the work has given back. Every number is one that somebody wrote down.

import type { HubMeasure } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Page } from "../work/kit/Page.js";
import { Nothing, Panel } from "../work/kit/Panel.js";
import { Bar, Word } from "../work/kit/Say.js";
import { type Column, Table } from "../work/kit/Table.js";
import { resultsQuery } from "./api.js";
import { fullDate } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { Hours } from "./Hours.js";
import { ProductMark } from "./ProductName.js";
import { Reading } from "./windows/bits.js";
import { W } from "./words.js";

export function Results() {
  usePageTitle(W.tabs.results);
  const query = useQuery(resultsQuery);
  const { data } = query;
  return (
    <Page title={W.tabs.results}>
      {!data ? (
        <Reading query={query} blocks={["", ""]} />
      ) : (
        <>
          <Panel title={W.measures} count={data.measures.length || undefined}>
            {data.measures.length === 0 ? (
              <Nothing line={W.noMeasures} />
            ) : (
              <Measures rows={data.measures} />
            )}
          </Panel>
          {data.hours && data.hours.total > 0 && (
            <Panel title={W.hoursTitle} flush={false}>
              <Hours hours={data.hours} />
            </Panel>
          )}
        </>
      )}
    </Page>
  );
}

/** Where a measure stands between its beginning and its goal. `part`: 0 to 1 of the way, null where there is no way to say. */
export function wayOf({ values, goal, direction }: HubMeasure) {
  const first = values[0]?.value;
  const last = values.at(-1)?.value;
  if (first === undefined || last === undefined) return { word: W.way.none, part: null };
  const better = (a: number, b: number) => (direction === "down" ? a < b : a > b);
  if (goal !== null && !better(goal, last))
    return { word: W.way.there, tone: "good", part: 1 } as const;
  if (values.length < 2) return { word: W.way.first, part: null };
  if (better(first, last)) return { word: W.way.back, tone: "bad", part: null } as const;
  if (last === first) return { word: W.way.same, part: goal === null ? null : 0 };
  const part = goal === null || goal === first ? null : (last - first) / (goal - first);
  return { word: W.way.better, part };
}

function Measures({ rows }: { rows: HubMeasure[] }) {
  const value = (n: number | undefined | null) =>
    n === undefined || n === null ? null : W.number(n);
  const columns: Column<HubMeasure>[] = [
    {
      key: "name",
      head: W.measure,
      cell: ({ name, unit, source, product }) => (
        <span className="flex min-w-0 items-center gap-3" title={source ?? name}>
          {product && <ProductMark product={product.product} className="size-4 flex-none" />}
          <span className="grid min-w-0">
            <span className="truncate font-medium text-paper">{name}</span>
            <span className="lbl-plain truncate font-normal text-grey-5">
              {[unit, source].filter(Boolean).join(" · ")}
            </span>
          </span>
        </span>
      ),
    },
    {
      key: "way",
      head: W.column.state,
      cell: (one) => {
        const { word, tone, part } = { tone: undefined, ...wayOf(one) };
        return (
          <span className="grid gap-1.5 pr-6">
            <Word tone={tone}>{word}</Word>
            {part !== null && <Bar value={Math.min(1, Math.max(0, part))} of={1} />}
          </span>
        );
      },
      wide: "w-56",
    },
    {
      key: "first",
      head: W.began,
      cell: ({ values }) => value(values[0]?.value),
      wide: "w-28",
      right: true,
      extra: true,
    },
    {
      key: "goal",
      head: W.goal,
      cell: ({ goal }) => value(goal) ?? W.noGoal,
      wide: "w-28",
      right: true,
    },
    {
      key: "last",
      head: W.lastValue,
      cell: ({ values }) => <b className="font-medium text-paper">{value(values.at(-1)?.value)}</b>,
      wide: "w-28 max-rail:w-24",
      right: true,
      phone: true,
    },
    {
      key: "on",
      head: W.measuredOn,
      cell: ({ values }) => {
        const on = values.at(-1)?.on;
        return on && fullDate(on);
      },
      wide: "w-32",
      right: true,
      extra: true,
    },
  ];
  return (
    <Table
      label={W.measures}
      rows={rows}
      columns={columns}
      keyOf={(one) => one.id}
      productOf={(one) => one.product?.product ?? ""}
      tall
    />
  );
}
