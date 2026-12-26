// Kayıtlar: who did what, when, on which company (docs/workspace/screens.md, 4). Days head the rows; a row leads to the
// thing; the filters and the words stand in the address, and the same choice can be taken away as CSV.

import type { WorkEvent, WorkLog } from "@hq/contracts";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { toasts } from "../../ui/parts/Toast.js";
import { logQuery, refusalOf } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, type Search, useGo, useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Pager } from "../kit/Choices.js";
import { Named } from "../kit/Face.js";
import { FilterMenus, Filters } from "../kit/Filters.js";
import { Page } from "../kit/Page.js";
import { Nothing } from "../kit/Panel.js";
import { type Column, Table } from "../kit/Table.js";
import { csvText, saveCsv } from "../report/csv.js";
import { useFrame } from "../Shell.js";
import { clock, count, date, when } from "../say.js";
import { failure, W } from "../words.js";

/** The CSV stops here: a longer log is narrowed by the filters. */
const CSV_PAGES = 40;

const asked = ({ who, kind, team, q, sayfa }: Search) => ({ who, kind, team, q, page: sayfa });

export function Log() {
  useWay([{ label: W.pages.log }]);
  const search = useSearch();
  const go = useGo();
  const queries = useQueryClient();
  const [words, setWords] = useState(search.q ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (words === (search.q ?? "")) return;
    const later = setTimeout(() => go.ask({ q: words || undefined, sayfa: undefined }), 300);
    return () => clearTimeout(later);
  }, [words, search.q, go]);
  const log = useQuery({ ...logQuery(asked(search)), placeholderData: keepPreviousData });

  const download = async () => {
    setBusy(true);
    try {
      const rows: WorkEvent[] = [];
      for (let page = 1; page <= CSV_PAGES; page++) {
        const got = await queries.fetchQuery(
          logQuery({ ...asked(search), page: page > 1 ? String(page) : undefined }),
        );
        rows.push(...got.rows);
        if (got.rows.length === 0 || page * got.pageSize >= got.total) break;
      }
      const teams = new Map(log.data?.facets.team.map((one) => [one.key, one.name]));
      saveCsv(
        "kayitlar.csv",
        csvText(
          ["Tarih", "Saat", "Kim", "Ne", "Şirket", "Ekip"],
          rows.map((event) => [
            date(event.at),
            clock(event.at),
            event.who,
            event.line,
            event.about?.name ?? "",
            event.team ? (teams.get(event.team) ?? "") : "",
          ]),
        ),
      );
    } catch (error) {
      toasts.show({ line: failure(refusalOf(error)) });
    }
    setBusy(false);
  };

  return (
    <Page
      title={W.pages.log}
      acts={
        <Button
          label="CSV indir"
          loading={busy}
          closed={!log.data?.total}
          onPress={() => void download()}
        />
      }
    >
      <Ask of={log} rows={12}>
        {(data) => <Body data={data} words={words} setWords={setWords} />}
      </Ask>
    </Page>
  );
}

function Body({
  data: { rows, total, page, pageSize, facets },
  words,
  setWords,
}: {
  data: WorkLog;
  words: string;
  setWords: (words: string) => void;
}) {
  const go = useGo();
  const { teams } = useFrame();
  const search = useSearch();
  const groups = [
    { ask: "who", name: "Kim", facet: facets.who },
    { ask: "kind", name: "Tür", facet: facets.kind },
    { ask: "team", name: "Ekip", facet: facets.team },
  ];
  const names = new Map(teams.map((team) => [team.key as string, team.name]));
  const days = new Map<string, WorkEvent[]>();
  for (const event of rows) {
    const day = dayOf(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  const columns: Column<WorkEvent>[] = [
    {
      key: "at",
      head: "Saat",
      cell: (e) => <span className="num text-grey-5">{clock(e.at)}</span>,
      wide: "w-18",
    },
    { key: "who", head: "Kim", cell: (e) => e.who, wide: "w-32", extra: true },
    {
      key: "line",
      head: "Ne",
      cell: (e) => (
        <span className="text-paper" title={e.line}>
          {e.line}
        </span>
      ),
      phone: true,
    },
    {
      key: "about",
      head: "Kimin üzerinde",
      cell: (e) => (e.about ? <Named face={e.about} /> : null),
      wide: "w-52",
      extra: true,
    },
    {
      key: "team",
      head: "Ekip",
      cell: (e) => <span className="text-grey-5">{e.team ? names.get(e.team) : ""}</span>,
      wide: "w-40",
      extra: true,
    },
  ];
  const filtered = !!(search.who || search.kind || search.team || search.q);
  return (
    <div className="flex items-start gap-8">
      <Filters groups={groups} />
      <div className="grid min-w-0 flex-1 gap-3">
        <FilterMenus groups={groups} />
        <div className="flex items-end justify-between gap-4">
          <Field
            label="Kayıtlarda arayın"
            hideLabel
            icon="search"
            example="Kayıtlarda arayın"
            value={words}
            onChange={setWords}
            className="w-72"
          />
          <span className="lbl-plain text-grey-5">{count(total)} kayıt</span>
        </div>
        <div className="border border-grey-2 bg-grey-1">
          {rows.length === 0 ? (
            <Nothing line={filtered ? "Bu seçimle bir kayıt yok." : "Henüz bir kayıt yok."}>
              {filtered && (
                <Button
                  label="Filtreleri kaldır"
                  onPress={() => {
                    setWords("");
                    go.to(at.log);
                  }}
                />
              )}
            </Nothing>
          ) : (
            [...days].map(([day, events]) => (
              <section key={day} aria-label={day}>
                <h2 className="lbl-plain border-b border-grey-2 bg-night px-4 py-2 font-medium text-grey-6">
                  {day}
                </h2>
                <Table
                  label={`${day} kayıtları`}
                  headless
                  rows={events}
                  columns={columns}
                  keyOf={(e) => e.id}
                  to={(e) =>
                    e.to ? { to: e.to, label: `${clock(e.at)} ${e.who}: ${e.line}` } : null
                  }
                />
              </section>
            ))
          )}
        </div>
        <Pager page={page} size={pageSize} total={total} />
      </div>
    </div>
  );
}

/** "Bugün", "Dün", "23.12.2026" */
function dayOf(moment: string): string {
  const said = when(moment);
  if (said.startsWith("bugün")) return "Bugün";
  if (said.startsWith("dün")) return "Dün";
  return said;
}
