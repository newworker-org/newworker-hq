// The Brain window on the bench (sitting 1, A3): Şirket kartı and Yol, each state of the ruled
// preview's shots/bar (l-20b, l-30, l-30b, l-31, l-32, l-47) in a small stand-in app with its own window
// store. Sample words only, every name starts with "Örnek" (and newworker).

import type { Phase, PhaseItem, PhaseMove } from "@hq/contracts";
import { useLayoutEffect, useState } from "react";
import { LegendFoot } from "../frame/BrainWindow.js";
import { KartBody } from "../frame/KartTab.js";
import { type Fresh, type PayLink, type PaySeen, PayView } from "../frame/PayTab.js";
import type { PhaseSource } from "../frame/phaseSource.js";
import { GATES } from "../frame/phases.js";
import { sampleCard } from "../frame/sampleCard.js";
import { YolView } from "../frame/YolTab.js";
import { Button } from "../ui/parts/Button.js";
import { createWindows, WindowLayer, type WinTab } from "../ui/parts/Window.js";

export const BRAIN_WINDOW_STATES = [
  "kart",
  "kart-onlar",
  "kart-yok",
  "yol-bir-el",
  "yol-tamam",
  "yol-baska",
  "yol-eksik",
  "newworker",
  "pay-iki",
  "pay-yeni",
  "pay-kod",
  "pay-kapat",
  "pay-son-gun",
  "pay-bitti",
  "pay-taslak",
  "pay-taslak-onayli",
] as const;
export type BrainWindowState = (typeof BRAIN_WINDOW_STATES)[number];

const ME = "00000000-0000-4000-8000-000000000001";
const person = { id: ME, name: "Örnek Kişi" };
const mv = (
  n: number,
  from: Phase,
  to: Phase,
  at: string,
  by: PhaseMove["by"] = person,
): PhaseMove => ({
  id: `00000000-0000-4000-8000-00000000010${n}`,
  at: `${at}T09:00:00`,
  from,
  to,
  missing: [],
  by,
  note: null,
});
const MOVES = [
  mv(3, "P2", "P3", "2026-12-07"),
  mv(2, "P1", "P2", "2026-11-18"),
  mv(1, "P0", "P1", "2026-11-03", null),
];
const tick = (
  at: string,
  by: PhaseItem["tick"] extends infer T ? (T extends { by: infer B } ? B : never) : never,
) => ({
  by,
  at: `${at}T09:00:00`,
  source: null,
});
const ITEMS = (all: boolean): PhaseItem[] =>
  GATES.P3.map((g) => ({
    id: g.id as PhaseItem["id"],
    auto: g.auto,
    exam: false,
    tick:
      g.id === "p3-anladik" && !all
        ? null
        : tick(g.id === "p3-yukleme" ? "2026-12-09" : "2026-12-10", g.auto ? null : person),
  }));

function yolSource(items: PhaseItem[]): PhaseSource {
  const ticks: PhaseSource["ticks"] = Object.fromEntries(
    items.filter((i) => i.tick).map((i) => [i.id, { by: i.auto ? "system" : "hand", note: "" }]),
  );
  return { ticks, tick: () => {}, move: () => {} };
}

// Paylaşım: the links as the reads give them, around a fixed "now" (13 Dec 2026, 12:00).
const NOW = new Date(2026, 11, 13, 12).getTime();
const HOUR = 3_600_000;
const link = (n: number, ms: number, opens = 0, rest: Partial<PayLink> = {}): PayLink => ({
  id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`,
  report_id: "00000000-0000-4000-8000-000000000300",
  sections: ["I"],
  expires_at: new Date(NOW + ms).toISOString(),
  revoked_at: null,
  locked: false,
  tries: 0,
  opens,
  last_opened_at: opens > 0 ? new Date(NOW - 18 * HOUR).toISOString() : null,
  ...rest,
});
const TWO = [
  link(1, 76 * HOUR, 2, { made_for: "Örnek Yönetici · genel müdür", questions: 1 }),
  link(2, 116 * HOUR, 0, { made_for: "Satın alma müdürü" }),
];
const FRESH: Fresh = { id: link(3, 0).id, path: "/p/Ornek_bench_token_0123456789", code: "274619" };
/** Kim ne gördü on the bench: the last openings and questions, newest first (F5.6, F5.7). */
const SEEN: PaySeen[] = [
  {
    at: new Date(NOW - 16 * HOUR).toISOString(),
    link_id: "00000000-0000-4000-8000-000000000201",
    made_for: "Örnek Yönetici · genel müdür",
    kind: "question",
    part: null,
    seconds: null,
    question: "Depolardaki belge yükü ne kadar?",
  },
  {
    at: new Date(NOW - 17 * HOUR).toISOString(),
    link_id: "00000000-0000-4000-8000-000000000201",
    made_for: "Örnek Yönetici · genel müdür",
    kind: "part",
    part: "map",
    seconds: 360,
  },
  {
    at: new Date(NOW - 18 * HOUR).toISOString(),
    link_id: "00000000-0000-4000-8000-000000000201",
    made_for: "Örnek Yönetici · genel müdür",
    kind: "open",
    part: null,
    seconds: null,
  },
  {
    at: new Date(NOW - 27 * HOUR).toISOString(),
    link_id: "00000000-0000-4000-8000-000000000201",
    made_for: "Örnek Yönetici · genel müdür",
    kind: "part",
    part: "report",
    seconds: 95,
  },
];
const PAY_LINKS: Record<string, PayLink[]> = {
  "pay-iki": TWO,
  "pay-yeni": TWO,
  "pay-kod": [link(3, 72 * HOUR), ...TWO],
  "pay-kapat": TWO,
  "pay-son-gun": [link(1, 5 * HOUR + 60_000, 2), link(2, 116 * HOUR)],
  "pay-bitti": [
    link(1, 76 * HOUR, 2),
    link(2, -2 * HOUR, 1),
    link(3, 40 * HOUR, 0, { locked: true }),
  ],
  "pay-taslak-onayli": [],
};

function seed(state: BrainWindowState, store: ReturnType<typeof createWindows>) {
  const kart = state.startsWith("kart") || state === "newworker";
  const own = state === "newworker";
  const pay = state.startsWith("pay-");
  const tabs: WinTab[] | undefined = pay
    ? [
        { key: "kart", label: "Şirket kartı" },
        { key: "yol", label: "Yol", dot: true },
        { key: "pay", label: "Paylaşım" },
      ]
    : kart && !own
      ? [
          { key: "kart", label: "Şirket kartı" },
          { key: "yol", label: "Yol", dot: true },
        ]
      : state.startsWith("yol")
        ? [
            { key: "kart", label: "Şirket kartı" },
            { key: "yol", label: "Yol", dot: true },
          ]
        : undefined;
  const all = state === "yol-tamam";
  const items = ITEMS(all);
  const card = sampleCard(own ? "newworker" : "Örnek Lojistik");
  store.open({
    id: "brain",
    mode: "odak",
    title: own ? "newworker" : "Örnek Lojistik",
    controls: [],
    size: { w: 1000, h: 680, wl: 1080, hl: 740 },
    ...(tabs ? { tabs } : {}),
    tab: pay ? "pay" : kart ? "kart" : "yol",
    body: (win) =>
      win.tab === "pay" ? (
        <PayView
          name="Örnek Lojistik"
          share={{
            state: state === "pay-taslak" || state === "pay-taslak-onayli" ? "draft" : "open",
            link_id: null,
            expires_at: null,
            opens: 0,
            last_opened_at: null,
          }}
          links={PAY_LINKS[state] ?? []}
          seen={state === "pay-bitti" ? [] : SEEN}
          canMake={state !== "pay-taslak"}
          now={NOW}
          onMake={async () => FRESH}
          onExtend={async () => {}}
          onRevoke={async () => {}}
          onOpenDraft={() => {}}
          initial={
            state === "pay-yeni"
              ? { days: 3, who: "Örnek Muhasebe Müdürü" }
              : state === "pay-kod"
                ? { fresh: FRESH, copied: "code" }
                : state === "pay-kapat"
                  ? { ask: link(1, 0).id }
                  : {}
          }
        />
      ) : win.tab === "yol" ? (
        <YolView
          phase="P3"
          source={yolSource(items)}
          moves={MOVES}
          items={items}
          me={ME}
          initial={{
            ...(state === "yol-baska" ? { sel: "P4" as Phase } : {}),
            miss: state === "yol-eksik",
          }}
        />
      ) : (
        <KartBody
          card={state === "kart-yok" ? { ...card, tags: [], voice: null, for_us: [] } : card}
          view={state === "kart-onlar" ? "their" : "our"}
          slug="ornek-lojistik"
          // The hand edit (F6) in our view: a save that always succeeds, so each state can be pressed through.
          onSave={state === "kart-onlar" ? undefined : async () => {}}
          onTag={state === "kart-onlar" ? undefined : async () => {}}
        />
      ),
    // Yol and Paylaşım have no foot: the part draws none when the function gives nothing (a gap: its type asks for an object).
    foot: (win) =>
      win.tab !== "kart"
        ? (undefined as never)
        : {
            sum: <LegendFoot />,
            actions: (
              <>
                {!own && <Button label="Yeni araştırma turu" icon="find" />}
                <Button kind="main" label="Haritada gör" icon="go" />
              </>
            ),
          },
  });
}

/** A stand-in app: a bar of 48 and the page box; the window is its own. */
export function BrainWindowStage({ state, wide }: { state: BrainWindowState; wide: boolean }) {
  const [store] = useState(createWindows);
  useLayoutEffect(() => {
    store.reset();
    seed(state, store);
  }, [state, store]);
  return (
    <div
      data-win-stage={state}
      className={`relative grid grid-rows-[48px_minmax(0,1fr)] overflow-hidden border border-grey-2 bg-night ${
        wide ? "h-[1120px] w-[2200px]" : "h-[740px] w-[1180px]"
      }`}
    >
      <div className="flex items-center gap-6 border-b border-grey-2 px-4">
        <span className="text-head font-medium text-grey-6">HQ</span>
        <span className="text-grey-5">/</span>
        <span className="text-head font-medium">
          {state === "newworker" ? "newworker" : "Örnek Lojistik"}
        </span>
      </div>
      <main className="p-6">
        <h2 className="text-title font-medium">Harita</h2>
      </main>
      <WindowLayer store={store} stage follow={false} />
    </div>
  );
}
