// Hafıza: what the teams may believe (docs/workspace/screens.md, 3). What waits to be believed stands first; then every
// line. The teams read only the lines in force, at the start of every run.

import { type WorkMemory, type WorkMemoryRow, workMemory } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { toasts } from "../../ui/parts/Toast.js";
import { memoryQuery, refusalOf, useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, useGo, useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { FilterMenus, Filters } from "../kit/Filters.js";
import { Page } from "../kit/Page.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { Word } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { useFrame } from "../Shell.js";
import { count, date } from "../say.js";
import { failure, W } from "../words.js";
import { AddLine, Line, MEMORY, whereOf } from "./MemoryLine.js";

/** One order about a line, and what is said when the service refuses it. */
export function useChange() {
  return useSend<{ id: string; text?: string; state?: "active" | "retired" }, WorkMemory>(
    workMemory,
    ({ id }) => `memory/${encodeURIComponent(id)}`,
    "POST",
    ({ id, ...body }) => body,
  );
}

export function Memory() {
  useWay([{ label: W.pages.memory }]);
  const { can } = useFrame();
  const { kind, state, team, kayit } = useSearch();
  const [adding, setAdding] = useState(false);
  const all = useQuery(memoryQuery());
  const shown = useQuery(memoryQuery({ kind, state, team }));
  const lines = all.data?.rows ?? [];
  const inForce = lines.filter((row) => row.state === "active").length;
  return (
    <Page
      title={W.pages.memory}
      facts={
        all.data &&
        `Ekipler her çalışmanın başında yalnız yürürlükteki satırları okur. Yürürlükte: ${count(inForce)}.`
      }
      acts={
        (can.decide || can.manage) && (
          <Button kind="main" label="Satır ekle" onPress={() => setAdding(true)} />
        )
      }
    >
      <Ask of={all} rows={8}>
        {({ rows }) => <Proposed rows={rows.filter((row) => row.state === "proposed")} />}
      </Ask>
      <Ask of={shown} rows={8}>
        {(data) => <Lines data={data} />}
      </Ask>
      <Line row={lines.find((row) => row.id === kayit) ?? null} />
      {adding && <AddLine onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Proposed({ rows }: { rows: WorkMemoryRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Panel title="Önerilenler" count={rows.length}>
      <ul>
        {rows.map((row) => (
          <Proposal key={row.id} row={row} />
        ))}
      </ul>
    </Panel>
  );
}

function Proposal({ row }: { row: WorkMemoryRow }) {
  const { can } = useFrame();
  const send = useChange();
  const [edited, setEdited] = useState<string | null>(null);
  const change = (given: { text?: string; state?: "active" | "retired" }, said: string) =>
    send.mutate(
      { id: row.id, ...given },
      {
        onSuccess: () => {
          setEdited(null);
          toasts.show({ line: said });
        },
      },
    );
  return (
    <li className="grid grid-cols-1 gap-2 border-b border-grey-2 px-4 py-3 last:border-b-0">
      <div className="flex items-start gap-4 max-rail:grid max-rail:grid-cols-1">
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
          <p className="break-words text-paper">{row.text}</p>
          <p className="lbl-plain text-grey-5">
            {[`Öneren: ${row.from}`, row.why, whereOf(row)].filter(Boolean).join(" · ")}
          </p>
        </div>
        {can.manage && edited === null && (
          <div className="flex flex-none flex-wrap gap-2">
            <Button
              label="Reddet"
              onPress={() => change({ state: "retired" }, "Öneri reddedildi.")}
            />
            <Button label="Düzelt" onPress={() => setEdited(row.text)} />
            <Button
              label="Kabul et"
              onPress={() => change({ state: "active" }, "Satır yürürlüğe girdi.")}
            />
          </div>
        )}
      </div>
      {edited !== null && (
        <div className="grid max-w-140 gap-2">
          <Field
            kind="many"
            label="Satırın doğrusu"
            value={edited}
            onChange={setEdited}
            max={500}
          />
          <div className="flex flex-wrap gap-2">
            <Button label="Geri" onPress={() => setEdited(null)} />
            <Button
              label="Düzeltip kabul et"
              closed={edited.trim().length < 3}
              loading={send.isPending}
              onPress={() =>
                change({ text: edited.trim(), state: "active" }, "Satır yürürlüğe girdi.")
              }
            />
          </div>
        </div>
      )}
      {!can.manage && (
        <p className="lbl-plain text-grey-5">Bir yönetici onaylayınca yürürlüğe girer.</p>
      )}
      {send.error && (
        <p role="alert" className="text-(--nw-late-word)">
          {failure(refusalOf(send.error))}
        </p>
      )}
    </li>
  );
}

function Lines({ data: { rows, facets } }: { data: WorkMemory }) {
  const { kind, state, team } = useSearch();
  const search = useSearch();
  const go = useGo();
  const filtered = !!(kind || state || team);
  // What is proposed stands above; here it shows only when asked for.
  const lines = state ? rows : rows.filter((row) => row.state !== "proposed");
  const groups = [
    { ask: "kind", name: "Tür", facet: facets.kind },
    { ask: "state", name: "Durum", facet: facets.state },
    { ask: "team", name: "Ekip", facet: facets.team },
  ];
  const columns: Column<WorkMemoryRow>[] = [
    {
      key: "text",
      head: "Satır",
      cell: (row) => (
        <span className="grid min-w-0">
          <span
            className={`truncate ${row.state === "retired" ? "text-grey-5" : "text-paper"}`}
            title={row.text}
          >
            {row.text}
          </span>
          {row.settings && row.state === "active" && (
            <span className="lbl-plain text-grey-5">Ekibin ayarlarında değişir</span>
          )}
          {row.state !== "active" && (
            <span className="lbl-plain">
              <Word tone={row.state === "proposed" ? "waits" : "quiet"}>
                {MEMORY.state[row.state]}
              </Word>
            </span>
          )}
        </span>
      ),
    },
    { key: "kind", head: "Tür", cell: (row) => MEMORY.kind[row.kind], wide: "w-24", phone: true },
    { key: "where", head: "Nerede", cell: (row) => whereOf(row), wide: "w-36", extra: true },
    { key: "from", head: "Kimden", cell: (row) => row.from, wide: "w-32", extra: true },
    { key: "used", head: "Kullanıldı", cell: (row) => count(row.used), wide: "w-24", right: true },
    { key: "at", head: "Tarih", cell: (row) => date(row.at), wide: "w-26", right: true },
  ];
  return (
    <div className="flex items-start gap-8">
      <Filters groups={groups} />
      <div className="grid min-w-0 flex-1 gap-3">
        <FilterMenus groups={groups} />
        <Panel title="Satırlar" count={lines.length}>
          {lines.length === 0 ? (
            <Nothing
              line={filtered ? "Bu filtrelerle bir satır yok." : "Henüz yürürlükte bir satır yok."}
            >
              {filtered && <Button label="Filtreleri kaldır" onPress={() => go.to(at.memory)} />}
            </Nothing>
          ) : (
            <Table
              label="Hafıza satırları"
              rows={lines}
              columns={columns}
              keyOf={(row) => row.id}
              // A line that is one of a team's settings is mended there, not here.
              to={(row) =>
                row.settings
                  ? {
                      to: at.config(row.settings.team, "varsayimlar"),
                      label: `${row.text}. Ekibin ayarlarında açılır`,
                    }
                  : { to: at.memory, search: { ...search, kayit: row.id }, label: row.text }
              }
              tall
            />
          )}
        </Panel>
      </div>
    </div>
  );
}
