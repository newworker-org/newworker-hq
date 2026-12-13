// Sor on the bench (sitting 1, B4): each state of the ruled preview's shots/book b4-01 to b4-11 in a
// small stand-in app with its own window store, and a recorded Ask of its own (no live engine).
// Sample words only; every name starts with "Örnek" (and newworker).

import { MessageSquare } from "lucide-react";
import { useLayoutEffect, useMemo, useState } from "react";
import { type Paper, SorBody } from "../ask/Sor.js";
import { type Ask, AskContext } from "../ask/store.js";
import type { Answer, AnswerSource, Conversation, Step, Turn } from "../ask/types.js";
import { createWindows, WindowLayer, type Windows, type WinPickBrain } from "../ui/parts/Window.js";

export const SOR_STATES = [
  "empty",
  "typed",
  "working",
  "answered",
  "source",
  "unknown",
  "hq",
  "hq-picked",
  "folded",
  "two",
] as const;
export type SorState = (typeof SOR_STATES)[number];

const PICK: WinPickBrain[] = [
  { id: "nw", name: "newworker", colour: 4, fill: "border-paper bg-paper" },
  { id: "ol", name: "Örnek Lojistik", colour: 2 },
  { id: "og", name: "Örnek Gıda", colour: 5 },
  { id: "om", name: "Örnek Market", colour: 3 },
];

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SRC: AnswerSource[] = [
  {
    n: 1,
    record_id: uuid(101),
    passage_id: uuid(201),
    title: "Örnek Sözleşme 2025.pdf",
    kind: "file",
    quote: "Madde 7.1: Standart teslim süresi 48 saattir.",
  },
  {
    n: 2,
    record_id: uuid(102),
    passage_id: uuid(202),
    title: "Ek protokol 1.pdf",
    kind: "file",
    quote: "Ek protokolde teslim süresi 72 saate çıkarılmıştır.",
  },
  {
    n: 3,
    record_id: uuid(103),
    passage_id: uuid(203),
    title: "Web sitesi · Hizmetler sayfası",
    kind: "web",
    quote: "Aynı gün teslimat yalnızca İzmir içinde verilir.",
  },
];
const known = (n: number, sentence: string, source: number) => ({
  n,
  sentence,
  facts: [uuid(300 + n)],
  sources: [source],
});

const answer = (over: Partial<Answer>): Answer => ({
  id: uuid(1),
  task_id: uuid(2),
  conversation_id: uuid(3),
  turn: 1,
  question: "Teslim süresi ne?",
  asked_by: { id: uuid(9), name: "Örnek Kişi" },
  asked_at: "2026-12-13T10:00:00+03:00",
  state: "ready",
  known: [],
  thinking: [],
  unchecked: [],
  found: true,
  sources: [],
  ms_total: 6800,
  oldest_fact: "2026-03-12",
  level: 2,
  seen: 40,
  used: 3,
  searched: null,
  cost_usd: 0.009,
  from_kept: false,
  kept: null,
  changed_at: null,
  flags: [],
  ask_back: null,
  ...over,
});
const step = (n: number, verb: string): Step => ({
  n,
  verb,
  target: "",
  state: "ok",
  model: null,
  ms: 400,
  cost_usd: 0,
  error: null,
  at: "2026-12-13T10:00:01+03:00",
});

const ANSWERED: Turn = {
  answer: answer({
    known: [
      known(1, "Sözleşmeye göre standart teslim süresi 48 saattir.", 1),
      known(2, "1 Mart 2026'dan bu yana ek protokolle 72 saat uygulanıyor.", 2),
      known(3, "Aynı gün teslim yalnızca İzmir içinde veriliyor.", 3),
    ],
    sources: SRC,
  }),
  steps: [step(1, "found"), step(2, "read"), step(3, "checked")],
};
const WORKING: Turn = {
  answer: answer({ state: "working", ms_total: null }),
  steps: [step(1, "asked"), step(2, "sent")],
};
const UNKNOWN: Turn = {
  answer: answer({ question: "Kârlılığımız ne?", found: false }),
  steps: [step(1, "found")],
};

const line = (n: number, title: string): Conversation => ({
  id: uuid(500 + n),
  day: "2026-12-12",
  started_at: `2026-12-12T0${n}:00:00+03:00`,
  last_at: `2026-12-12T0${n}:30:00+03:00`,
  turns: 1,
  title,
  mine: true,
});
const RECENT = [
  line(3, "Teslim süresi ne?"),
  line(2, "En büyük üç müşteri kim?"),
  line(1, "Gecikme cezası var mı?"),
];

/** A recorded Ask with its own draft; the bench window reads it as the app's store. */
function Recorded({
  slug,
  turns,
  draft,
  children,
}: {
  slug: string;
  turns: Turn[];
  draft: string;
  children: React.ReactNode;
}) {
  const [text, setText] = useState(draft);
  const ask = useMemo<Ask>(() => {
    const none = () => {};
    return {
      source: "bench",
      today: "2026-12-13",
      loading: false,
      asking: "ok",
      brainEmpty: false,
      starters: [],
      conversations: turns.length === 0 ? RECENT : [],
      saved: [],
      conversationId: null,
      title: "Konuşma",
      turns,
      live: false,
      lines: [],
      older: 0,
      busy: turns.some((t) => t.answer.state === "working"),
      notice: null,
      draft: text,
      selected: null,
      openSteps: new Set(),
      openOld: new Set(),
      local: {},
      place: { current: null },
      setDraft: setText,
      send: () => true,
      retry: none,
      newConversation: none,
      openConversation: none,
      answerOf: (id) => turns.find((t) => t.answer.id === id)?.answer ?? null,
      loadOlder: none,
      select: none,
      move: none,
      toggleSteps: none,
      toggleOld: none,
      keep: none,
      flag: none,
      undo: none,
      copy: none,
      pick: none,
      brain: slug,
      chooseBrain: none,
      theirs: false,
    };
  }, [slug, turns, text]);
  return <AskContext.Provider value={ask}>{children}</AskContext.Provider>;
}

function seed(state: SorState, store: Windows) {
  const hq = state.startsWith("hq");
  const turns =
    state === "working"
      ? [WORKING]
      : state === "answered" || state === "source"
        ? [ANSWERED]
        : state === "unknown"
          ? [UNKNOWN]
          : [];
  const first: Paper = state === "source" ? { answerId: ANSWERED.answer.id, n: 1 } : null;
  const brain = { name: "Örnek Lojistik", colour: 2 };
  const win = (id: string, slug: string | null, name: string, extra = {}) => ({
    id,
    icon: MessageSquare,
    title: "Sor",
    size: { w: 720, h: 640, wl: 800, hl: 760 },
    body: (
      <Recorded
        slug={slug ?? ""}
        turns={turns}
        draft={state === "typed" ? "Teslim süresi ne?" : ""}
      >
        <SorBody slug={slug} name={name} claims={228} first={first} store={store} />
      </Recorded>
    ),
    ...extra,
  });
  if (hq && state === "hq") {
    store.open(
      win("sor-hq", null, "", {
        brain: null,
        pick: PICK,
        picked: undefined,
        onPick: (id: string) => store.pick("sor-hq", id),
      }),
    );
    return;
  }
  if (hq) {
    store.open(
      win("sor-ol", "ol", "Örnek Lojistik", {
        brain,
        pick: PICK,
        picked: "ol",
        onPick: (id: string) => store.pick("sor-ol", id),
      }),
    );
    return;
  }
  if (state === "two") {
    store.open(win("sor-nw", "nw", "newworker", { brain: PICK[0], pinned: true }));
  }
  store.open(win("sor-ol", "ol", "Örnek Lojistik", { brain, folded: state === "folded" }));
}

/** A stand-in app: a bar of 48 and the page box; the window is its own. */
export function SorStage({ state, wide }: { state: SorState; wide: boolean }) {
  const [store] = useState(createWindows);
  useLayoutEffect(() => {
    store.reset();
    seed(state, store);
  }, [state, store]);
  const hq = state.startsWith("hq");
  return (
    <div
      data-win-stage={state}
      className={`relative grid grid-rows-[48px_minmax(0,1fr)] overflow-hidden border border-grey-2 bg-night ${
        wide ? "h-[1120px] w-[2200px]" : "h-[740px] w-[1180px]"
      }`}
    >
      <div className="flex items-center gap-6 border-b border-grey-2 px-4">
        <span className="text-head font-medium text-grey-6">HQ</span>
        {!hq && (
          <>
            <span className="text-grey-5">/</span>
            <span className="text-head font-medium">Örnek Lojistik</span>
          </>
        )}
      </div>
      <main className="p-6">
        <h2 className="text-title font-medium">{hq ? "Bugün" : "Harita"}</h2>
      </main>
      <WindowLayer store={store} stage follow={false} pickOpen={state === "hq"} />
    </div>
  );
}
