// /bench, "Parçalar": every part in every state, on one page (design/README.md 11.6). Our seats
// only (founder, engineer); anyone else gets the normal "not found" page. Sample text only, every
// name starts with "Örnek"; it reads no real data and writes nothing.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { meQuery } from "../api/queries.js";
import { NotFound } from "../places/Brain.js";
import { useTitle } from "../ui/bits.js";
import { FloatPanel } from "../ui/parts/FloatPanel.js";
import { Menu, PickRow } from "../ui/parts/Menu.js";
import { PageLoading } from "../ui/parts/PageState.js";
import { type Ctx, PARTS } from "./parts.js";
import type { DataSize, Seat } from "./samples.js";

/** The seats that see the bench. */
export const BENCH_ROLES = ["founder", "engineer"];

/** The state switch: Hepsi, or one state of 11.3 forced on every part. */
const STATE_CHOICES: [string, string][] = [
  ["all", "Hepsi"],
  ["rest", "Durgun"],
  ["hover", "Üstünde"],
  ["pressed", "Basılı"],
  ["focus", "Odakta"],
  ["loading", "Yükleniyor"],
  ["empty", "Boş"],
  ["error", "Hata"],
  ["done", "Bitti"],
  ["selected", "Seçili"],
];
const SEATS: [Seat, string][] = [
  ["ours", "Bizim koltuk"],
  ["customer", "Müşterinin kişisi"],
  ["guest", "Misafir"],
];
const SIZES: DataSize[] = [10, 1000, 100000];

/** A state column shows under a forced state when it is that state or a kind of it. */
const matches = (column: string, chosen: string) =>
  chosen === "all" || column === chosen || column.startsWith(`${chosen}-`);

export function Bench() {
  const me = useQuery(meQuery);
  const role = me.data?.person.role;
  useTitle(role && BENCH_ROLES.includes(role) ? "Parçalar" : undefined);
  const [partId, setPartId] = useState(PARTS[0]?.id ?? "button");
  const [chosen, setChosen] = useState("all");
  const [slow, setSlow] = useState(false);
  const [size, setSize] = useState<DataSize>(1000);
  const [seat, setSeat] = useState<Seat>("ours");
  // While it asks who is there, the page draws its blocks, not "not found".
  if (me.isPending) return <PageLoading />;
  if (!role || !BENCH_ROLES.includes(role)) return <NotFound />;
  const part = PARTS.find((p) => p.id === partId) ?? (PARTS[0] as (typeof PARTS)[number]);
  const ctx: Ctx = { size, seat, wide: typeof window !== "undefined" && window.innerWidth >= 2000 };
  const columns = part.states.filter((s) => matches(s, chosen));
  return (
    <div
      data-bench-page=""
      className={`relative h-full min-h-0 overflow-auto ${slow ? "slow-motion" : ""}`}
    >
      <FloatPanel id="bench-parts" title="Parçalar" contained>
        {PARTS.map((p) => (
          <PickRow key={p.id} current={p.id === part.id} onPick={() => setPartId(p.id)}>
            {p.name}
          </PickRow>
        ))}
      </FloatPanel>
      <div className="grid content-start gap-6 py-3 pr-6 pl-[316px]">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="mr-4 text-title font-medium">Parçalar</h1>
          <Menu
            label={`Durum: ${STATE_CHOICES.find(([id]) => id === chosen)?.[1]}`}
            items={STATE_CHOICES.map(([id, word]) => ({
              label: word,
              current: id === chosen,
              onPick: () => setChosen(id),
            }))}
          />
          <Menu
            label={`Hız: ${slow ? "Yavaş" : "Normal"}`}
            items={[
              { label: "Normal", current: !slow, onPick: () => setSlow(false) },
              { label: "Yavaş", current: slow, onPick: () => setSlow(true) },
            ]}
          />
          <Menu
            label={`Veri: ${size.toLocaleString("tr")}`}
            items={SIZES.map((n) => ({
              label: n.toLocaleString("tr"),
              current: n === size,
              onPick: () => setSize(n),
            }))}
          />
          <Menu
            label={`Koltuk: ${SEATS.find(([id]) => id === seat)?.[1]}`}
            items={SEATS.map(([id, word]) => ({
              label: word,
              current: id === seat,
              onPick: () => setSeat(id),
            }))}
          />
        </header>
        <h2 data-bench-part={part.id} className="text-head font-medium">
          {part.name} <span className="num text-grey-5">{part.id}</span>
        </h2>
        {columns.length === 0 ? (
          <p className="text-grey-5">Bu parçada bu durum yok.</p>
        ) : (
          part.kinds.map(([kind, kindName]) => (
            <section key={`${part.id}.${kind}.${chosen}.${size}.${seat}`} className="grid gap-3">
              <h3 className="text-grey-6">{kindName}</h3>
              <div className="flex flex-wrap items-start gap-x-10 gap-y-12 pb-6">
                {columns.map((state) => {
                  const drawn = part.draw(kind, state, ctx);
                  if (drawn === null) return null;
                  const id = `${part.id}.${kind}.${state}`;
                  return (
                    <div
                      key={id}
                      data-bench={id}
                      data-pressable={part.press?.(kind, state) || undefined}
                      data-press-at={part.press?.(kind, state) ? part.pressAt : undefined}
                      className="grid min-w-0 content-start gap-2"
                    >
                      <p className="num text-grey-5">{id}</p>
                      <div className="relative">{drawn}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
