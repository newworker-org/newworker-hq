// The new Bugün (F10; screen book sitting 2, part C, ruled 14 Dec 2026), for the HQ and for one Brain (C3).
//
// Head: "Bugün", the date and how many things wait. Two areas that scroll by themselves, the page never does: the
// queue in four steps (steps.ts), the more urgent the bigger, and the side column (Side.tsx). A step shows a few
// cards, then "N daha", which turns the queue area into Hepsi, the full list, in place (no second page).
// Answers are held 10 s with Geri al (decide.ts). Steps 3 and 4 take ticks and a bulk bar at the queue's foot.
// Keys: ↑ ↓ between cards, X ticks, Z takes the last answer back, Esc drops the ticks.

import type { BrainCard, RejectReason } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { brainsQuery } from "../api/queries.js";
import { H1, useTitle } from "../ui/bits.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { LINE_BG } from "../ui/parts/Swatch.js";
import { Failed, Loading } from "../ui/states.js";
import { cancelHold, onSettled, useHeldKeys, useHold } from "../waiting/hold.js";
import { age } from "../waiting/words.js";
import { Answers, BrainTag, EntryCard, Folded, Tick } from "./Card.js";
import { DecisionWindow } from "./Decide.js";
import { keyOf, undoAll, useAnswer, useColours, useWho } from "./decide.js";
import { type Entry, expandUploads, useWaiting, weight } from "./read.js";
import { Side } from "./Side.js";
import {
  type Answer,
  answersOf,
  bulkStep,
  SHOWN,
  STEP_NAME,
  STEP_TIP,
  STEPS,
  type Step,
  sharedAnswers,
} from "./steps.js";
import { kindWord, sentenceOf, T, todayWord } from "./words.js";

const n = (v: number) => v.toLocaleString("tr-TR");
/** Past this many rows Hepsi groups them by Brain. */
export const GROUP_PAST = 30;

/** On the wide screen each column keeps its place, even when the one before it is empty. */
const COLUMN = {
  stop: "wide:col-start-1",
  approve: "wide:col-start-2",
  ask: "wide:col-start-3",
} as const;

type Search = { hepsi?: 1; tur?: string; beyin?: string; is?: string };
type TickOf = (
  e: Entry,
  order: readonly Entry[],
) => { on: boolean; shown: boolean; onTick: (range: boolean) => void } | undefined;
type All = { step: Step | "all"; brain: string | null; q: string };
type Bulk = { id: number; keys: string[]; ids: string[]; word: string; step: Step };

/** What opens an entry in the middle. By default the decision window (Decide.tsx), walking the list from it. */
export type OpenEntry = (e: Entry, list: readonly Entry[]) => void;

/** The entries in the order of the steps (İş durdu first), each step oldest first as read. */
const byStep = (list: readonly Entry[]): Entry[] =>
  STEPS.flatMap((s) => list.filter((e) => e.step === s));

/** One Brain's Bugün: its address and name, and its card once the Brains list has it (Paylaşım reads it). */
export type QueueBrain = { slug: string; name: string; card?: BrainCard };

export function Queue({ brain, onOpen: openIn }: { brain?: QueueBrain; onOpen?: OpenEntry }) {
  useTitle(T.title);
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();
  const { read, entries: all } = useWaiting(brain?.slug);
  const colourOf = useColours();
  const whoOf = useWho();
  const answer = useAnswer();
  const held = useHeldKeys();
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [bulks, setBulks] = useState<Bulk[]>([]);
  const lastKeys = useRef<string[]>([]);
  const anchor = useRef<string | null>(null);
  const bulkId = useRef(0);
  const [walk, setWalk] = useState<{ list: Entry[]; start: number; n: number } | null>(null);
  const walkN = useRef(0);
  const [whole, setWhole] = useState<All | null>(() =>
    search.hepsi === 1 || search.beyin || search.tur
      ? {
          step: search.tur === "clash" || search.tur === "score" ? "ask" : "all",
          brain: search.beyin ?? null,
          q: "",
        }
      : null,
  );

  const entries = useMemo(() => all.filter((e) => !gone.has(e.id)), [all, gone]);

  // An entry whose held answer went through leaves the queue.
  useEffect(() => {
    const offs = entries.map((e) =>
      onSettled(keyOf(e), () => setGone((g) => new Set([...g, e.id]))),
    );
    return () => {
      for (const off of offs) off();
    };
  }, [entries]);

  // A bulk answer is over once none of its keys is held: what was taken back shows again.
  useEffect(() => {
    setBulks((bs) => bs.filter((b) => b.keys.some((k) => held.has(k))));
  }, [held]);

  const opened = useRef(new Set<string>());
  const startWalk = useCallback((list: readonly Entry[], start: number) => {
    walkN.current += 1;
    // An upload's questions are walked file by file (line E4).
    const from = list[start];
    const first = from?.line.kind === "upload" ? from.line.upload?.rows[0]?.record_id : from?.id;
    const flat = expandUploads(list);
    setWalk({
      list: flat,
      start: Math.max(
        0,
        flat.findIndex((x) => x.id === first),
      ),
      n: walkN.current,
    });
  }, []);

  // ?is=<id>: that entry is brought into view, and the decision window opens on it (once per address).
  useEffect(() => {
    if (!search.is || entries.length === 0) return;
    const at = entries.find(
      (e) => e.id === search.is || e.line.id === search.is || e.group?.id === search.is,
    );
    if (!at) return;
    const el = document.querySelector<HTMLElement>(`[data-card="${at.id}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("button")?.focus();
    if (!openIn && !opened.current.has(search.is)) {
      opened.current.add(search.is);
      const order = byStep(entries);
      startWalk(order, Math.max(0, order.indexOf(at)));
    }
  }, [search.is, entries, openIn, startWalk]);

  const open: OpenEntry = useCallback(
    (e, list) => {
      if (openIn) return openIn(e, list);
      // The window walks every waiting entry, in the order of the steps, starting from this one.
      const order = byStep(list.filter((x) => x.id === e.id || !held.has(keyOf(x))));
      startWalk(
        order,
        Math.max(
          0,
          order.findIndex((x) => x.id === e.id),
        ),
      );
    },
    [openIn, held, startWalk],
  );

  const waiting = entries.filter((e) => !held.has(keyOf(e)));
  const count = waiting.reduce((s, e) => s + weight(e), 0);
  const cut = read.data?.cut === true;

  const give = (list: readonly Entry[], a: Answer, reason?: RejectReason) => {
    // F11.8: Taslağı aç and Düzelt decide nothing: they go to the draft's report or to the team.
    if (a.act.type === "go") {
      void navigate({ to: a.act.to });
      return;
    }
    answer(list, a, reason);
    lastKeys.current = list.map(keyOf);
  };

  const tickOf: TickOf = (e, order) =>
    bulkStep(e.step)
      ? {
          on: ticked.has(e.id),
          shown: ticked.size > 0,
          onTick: (range: boolean) => {
            setTicked((t) => {
              const next = new Set(t);
              if (range && anchor.current) {
                const ids = order.filter((x) => bulkStep(x.step)).map((x) => x.id);
                const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(e.id)].sort(
                  (x, y) => x - y,
                );
                if (a !== undefined && b !== undefined && a >= 0)
                  for (const id of ids.slice(a, b + 1)) next.add(id);
              } else if (next.has(e.id)) next.delete(e.id);
              else next.add(e.id);
              anchor.current = e.id;
              return next;
            });
          },
        }
      : undefined;

  const inBulk = new Set(bulks.flatMap((b) => b.ids));
  const card = (e: Entry, order: readonly Entry[]) => (
    <EntryCard
      key={e.id}
      entry={e}
      answers={answersOf(e.line, whoOf(e))}
      colour={colourOf(e.line.brain?.slug)}
      askedByMe={whoOf(e).askedByMe}
      onAnswer={(a, r) => give([e], a, r)}
      onOpen={() => open(e, order)}
      tick={tickOf(e, order)}
      hidden={inBulk.has(e.id)}
    />
  );

  const pickedEntries = entries.filter((e) => ticked.has(e.id) && !held.has(keyOf(e)));
  const bulkBar = pickedEntries.length > 0 && (
    <BulkBar
      picked={pickedEntries}
      answers={(e) => answersOf(e.line, whoOf(e))}
      onAnswer={(word) => {
        const list = pickedEntries;
        const pairs = list.flatMap((e) => {
          const a = answersOf(e.line, whoOf(e)).find((x) => x.word === word);
          return a ? [[e, a] as const] : [];
        });
        for (const [e, a] of pairs) answer([e], a);
        const keys = pairs.map(([e]) => keyOf(e));
        lastKeys.current = keys;
        bulkId.current += 1;
        setBulks((bs) => [
          ...bs,
          {
            id: bulkId.current,
            keys,
            ids: pairs.map(([e]) => e.id),
            word,
            step: pairs[0]?.[0].step ?? "ask",
          },
        ]);
        setTicked(new Set());
      }}
      onDrop={() => setTicked(new Set())}
      onWalk={() => {
        startWalk(byStep(pickedEntries), 0);
        setTicked(new Set());
      }}
    />
  );

  const onKeys = (ev: React.KeyboardEvent) => {
    const t = ev.target as HTMLElement;
    if (t.closest("input,textarea,select,[aria-modal]")) return;
    const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-queue] [data-card]"));
    const at = cards.findIndex((c) => c.contains(t));
    const focus = (i: number) => cards[i]?.querySelector<HTMLElement>("button,a[href]")?.focus();
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      focus(
        at < 0
          ? 0
          : Math.max(0, Math.min(cards.length - 1, at + (ev.key === "ArrowDown" ? 1 : -1))),
      );
    } else if (ev.key === "x" || ev.key === "X") {
      cards[at]?.querySelector<HTMLElement>("[data-tick]")?.click();
    } else if (ev.key === "z" || ev.key === "Z") {
      undoAll(lastKeys.current);
    } else if (ev.key === "Escape" && ticked.size > 0) {
      setTicked(new Set());
    }
  };

  const brainName = brain?.name;
  const head = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="grid gap-2">
        <H1 className="flex items-center gap-3 text-title leading-[1.1] font-medium tracking-[-0.01em]">
          {brain && (
            <i
              aria-hidden="true"
              className={`block size-3 flex-none ${(() => {
                const c = colourOf(brain.slug);
                return c === "own" ? "bg-paper" : LINE_BG[c];
              })()}`}
            />
          )}
          {T.title}
        </H1>
        {read.data && (
          <p className="text-lead text-grey-6">
            {brainName ?? todayWord()} ·{" "}
            {count === 0 ? (
              brainName ? (
                T.noneIn(brainName)
              ) : (
                T.nothing
              )
            ) : (
              <>
                <b className="font-medium text-paper">
                  {n(count)}
                  {cut ? "+" : ""}
                </b>{" "}
                {T.waiting(count).replace(/^\S+ /, "")}
              </>
            )}
          </p>
        )}
      </div>
      {count > 0 && (
        <Button
          kind="main"
          size="M"
          label={`${T.sequence} · ${n(waiting.length)}`}
          onPress={() => startWalk(byStep(waiting), 0)}
        />
      )}
    </div>
  );

  let body: ReactNode;
  if (read.isError && !read.data)
    body = (
      <Failed what={T.readFailed} onRetry={() => void read.refetch()} retrying={read.isFetching} />
    );
  else if (!read.data) body = <Loading />;
  else if (whole)
    body = (
      <Whole
        state={whole}
        set={setWhole}
        entries={entries}
        held={held}
        brainFixed={brain !== undefined}
        colourOf={colourOf}
        whoOf={whoOf}
        onAnswer={give}
        onOpen={open}
        tickOf={tickOf}
        onBack={() => {
          setWhole(null);
          if (search.hepsi || search.beyin || search.tur)
            void navigate({ to: ".", replace: true, search: {} as never });
        }}
      />
    );
  else
    body = (
      <div className="grid gap-8 wide:grid-cols-3 wide:items-start">
        {(["stop", "approve", "ask"] as const).map((step) => {
          const of = entries.filter(
            (e) => e.step === step || (step === "ask" && e.step === "note"),
          );
          if (of.length === 0) return null;
          return (
            <div key={step} className={`grid content-start gap-8 ${COLUMN[step]}`}>
              {[step, ...(step === "ask" ? (["note"] as const) : [])].map((s) => (
                <StepBlock
                  key={s}
                  step={s}
                  entries={entries.filter((e) => e.step === s)}
                  ticked={ticked}
                  setTicked={setTicked}
                  bulks={bulks.filter((b) => b.step === s)}
                  card={(e) => card(e, entries)}
                  onMore={() => setWhole({ step: s, brain: null, q: "" })}
                />
              ))}
            </div>
          );
        })}
      </div>
    );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the queue (↑ ↓, X, Z, Esc) work from any card in it
    <div data-middle="" className="flex h-full min-h-0 flex-col" onKeyDown={onKeys}>
      <div className="flex-none px-gutter pt-6 pb-6 desk:px-10">{head}</div>
      <div className="grid min-h-0 flex-1 grid-cols-1 side:grid-cols-[1fr_384px] wide:grid-cols-[1fr_480px]">
        <section data-queue="" aria-label={T.title} className="relative flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-gutter pb-10 desk:px-10">{body}</div>
          {bulkBar}
        </section>
        <div className="min-h-0 overflow-y-auto border-grey-2 px-gutter pb-10 side:border-l side:px-6">
          <Side brain={brain} colourOf={colourOf} />
        </div>
      </div>
      {walk && (
        <DecisionWindow
          key={walk.n}
          list={walk.list}
          start={walk.start}
          whoOf={whoOf}
          colourOf={colourOf}
          onAnswer={(e, a, r) => give([e], a, r)}
          onEnd={() => setWalk(null)}
        />
      )}
    </div>
  );
}

/** One step: its label row (name, count, "?", Hepsini seç), its first cards, then "N daha". */
function StepBlock({
  step,
  entries,
  ticked,
  setTicked,
  bulks,
  card,
  onMore,
}: {
  step: Step;
  entries: Entry[];
  ticked: ReadonlySet<string>;
  setTicked: (t: ReadonlySet<string>) => void;
  bulks: Bulk[];
  card: (e: Entry) => ReactNode;
  onMore: () => void;
}) {
  if (entries.length === 0) return null;
  const shown = entries.slice(0, SHOWN[step]);
  const rest = entries.slice(SHOWN[step]).reduce((s, e) => s + weight(e), 0);
  const total = entries.reduce((s, e) => s + weight(e), 0);
  const id = `adim-${step}`;
  const layout =
    step === "note"
      ? "grid gap-2"
      : step === "ask"
        ? "grid gap-3 min-[1280px]:grid-cols-2 wide:grid-cols-1"
        : "grid gap-4 min-[1280px]:grid-cols-2 wide:grid-cols-1";
  return (
    <section data-step-block={step} aria-labelledby={id} className="grid content-start gap-3">
      <div className="flex h-8 items-center gap-2">
        <h2 id={id} className="lbl text-grey-6">
          {STEP_NAME[step]}
        </h2>
        <span className="num text-paper">{n(total)}</span>
        <BareButton
          onPress={() => {}}
          title={STEP_TIP[step]}
          label={STEP_TIP[step]}
          className="cursor-help px-1 text-name text-grey-5"
        >
          ?
        </BareButton>
        {bulkStep(step) && (
          <BareButton
            onPress={() => setTicked(new Set([...ticked, ...entries.map((e) => e.id)]))}
            className="ml-auto cursor-pointer text-name text-grey-6 hover:text-paper"
          >
            {T.pickAll}
          </BareButton>
        )}
      </div>
      {bulks.map((b) => (
        <BulkFolded key={b.id} bulk={b} />
      ))}
      <ul aria-label={STEP_NAME[step]} className={layout}>
        {shown.map(card)}
      </ul>
      {rest > 0 && (
        <div>
          <Button kind="quiet" size="M" label={T.more(rest)} onPress={onMore} />
        </div>
      )}
    </section>
  );
}

/** The one line a bulk answer folds into: "3 karar: Yenisi geçsin", Geri al for all. */
function BulkFolded({ bulk }: { bulk: Bulk }) {
  const hold = useHold(bulk.keys[0] ?? "");
  if (!hold || hold.phase === "failed") return null;
  return (
    <Folded
      words={T.decidedMany(bulk.keys.length, bulk.word)}
      hold={hold}
      onUndo={() => undoAll(bulk.keys)}
    />
  );
}

/** The bar at the queue's foot while cards are ticked: "3 seçili", the shared answers, Seçimi bırak. */
function BulkBar({
  picked,
  answers,
  onAnswer,
  onDrop,
  onWalk,
}: {
  picked: Entry[];
  answers: (e: Entry) => Answer[];
  onAnswer: (word: string) => void;
  onDrop: () => void;
  onWalk: () => void;
}) {
  const shared = sharedAnswers(picked.map(answers));
  return (
    <div
      role="toolbar"
      aria-label={T.picked(picked.length)}
      className="rise-in flex h-14 flex-none items-center gap-3 border-t border-grey-4 bg-grey-2 px-gutter desk:px-10"
    >
      <span className="text-name font-medium">{T.picked(picked.length)}</span>
      {shared.map((s, i) => (
        <Button
          key={s.word}
          kind={i === 0 ? "main" : "quiet"}
          size="M"
          label={`${s.word} · ${n(s.count)}`}
          onPress={() => onAnswer(s.word)}
        />
      ))}
      <Button
        kind={shared.length === 0 ? "main" : "quiet"}
        size="M"
        label={`${T.sequence} · ${n(picked.length)}`}
        onPress={onWalk}
      />
      <BareButton
        onPress={onDrop}
        className="ml-auto cursor-pointer text-name text-grey-6 hover:text-paper"
      >
        {T.dropPick}
      </BareButton>
    </div>
  );
}

/** Hepsi: the full list in the queue's place, with the steps as chips, the Brain picker and a search. */
function Whole({
  state,
  set,
  entries,
  held,
  brainFixed,
  colourOf,
  whoOf,
  onAnswer,
  onOpen,
  tickOf,
  onBack,
}: {
  state: All;
  set: (s: All) => void;
  entries: Entry[];
  held: ReadonlySet<string>;
  brainFixed: boolean;
  colourOf: ReturnType<typeof useColours>;
  whoOf: ReturnType<typeof useWho>;
  onAnswer: (list: readonly Entry[], a: Answer, reason?: RejectReason) => void;
  onOpen: OpenEntry;
  tickOf: TickOf;
  onBack: () => void;
}) {
  const brains = useQuery(brainsQuery).data?.brains ?? [];
  const live = entries.filter((e) => !held.has(keyOf(e)));
  const byBrain = live.filter((e) => state.brain === null || e.line.brain?.slug === state.brain);
  const q = state.q.trim().toLocaleLowerCase("tr-TR");
  const found = byBrain
    .filter((e) => state.step === "all" || e.step === state.step)
    .filter(
      (e) =>
        q === "" ||
        sentenceOf(e.line).toLocaleLowerCase("tr-TR").includes(q) ||
        (e.line.brain?.name ?? "").toLocaleLowerCase("tr-TR").includes(q),
    );
  const countOf = (s: Step | "all") =>
    byBrain.filter((e) => s === "all" || e.step === s).reduce((t, e) => t + weight(e), 0);
  const grouped = found.length > GROUP_PAST && state.brain === null;
  const groups = grouped
    ? [...new Set(found.map((e) => e.line.brain?.slug ?? ""))].map((slug) => ({
        slug,
        rows: found.filter((e) => (e.line.brain?.slug ?? "") === slug),
      }))
    : [{ slug: null as string | null, rows: found }];
  const nameOf = (slug: string) =>
    brains.find((b) => b.slug === slug)?.name ??
    live.find((e) => e.line.brain?.slug === slug)?.line.brain?.name ??
    slug;
  const shownBrains = [...new Set(live.map((e) => e.line.brain?.slug).filter(Boolean))] as string[];
  const total = found.reduce((t, e) => t + weight(e), 0);
  return (
    <div data-whole="" className="grid content-start gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <BareButton
          onPress={onBack}
          className="mr-2 h-8 cursor-pointer text-name text-grey-6 underline hover:text-paper"
        >
          {T.priority}
        </BareButton>
        {(["all", ...STEPS] as const).map((s) => (
          <BareButton
            key={s}
            pressed={state.step === s}
            onPress={() => set({ ...state, step: s })}
            className={`flex h-8 cursor-pointer items-center gap-2 border px-3 text-name ${state.step === s ? "border-paper text-paper" : "border-grey-3 text-grey-6 hover:bg-grey-2"}`}
          >
            {s === "all" ? T.all : STEP_NAME[s]} <span className="num">{n(countOf(s))}</span>
          </BareButton>
        ))}
        {!brainFixed && (
          <Field
            kind="picker"
            label={T.allBrains}
            hideLabel
            choices={[T.allBrains, ...shownBrains.map(nameOf)]}
            chosen={state.brain === null ? T.allBrains : nameOf(state.brain)}
            onChoose={(c) =>
              set({ ...state, brain: shownBrains.find((slug) => nameOf(slug) === c) ?? null })
            }
            className="w-56"
          />
        )}
        <Field
          kind="one"
          label={T.search}
          hideLabel
          example={T.search}
          value={state.q}
          onChange={(q) => set({ ...state, q })}
          className="w-64"
        />
      </div>
      {found.length === 0 ? (
        <p className="text-name text-grey-6">{q ? T.noneFound : T.nothing}</p>
      ) : (
        groups.map((g) => (
          <section key={g.slug ?? "all"} className="grid gap-1" aria-label={g.slug ?? T.all}>
            {g.slug !== null && (
              <h3 className="lbl flex h-8 items-center gap-2 text-grey-6">
                {g.rows[0]?.line.brain?.name ?? "HQ"}
                <span className="num text-paper">
                  {n(g.rows.reduce((t, e) => t + weight(e), 0))}
                </span>
              </h3>
            )}
            <ul className="grid">
              {g.rows.map((e) => (
                <Row
                  key={e.id}
                  entry={e}
                  showBrain={g.slug === null}
                  colour={colourOf(e.line.brain?.slug)}
                  answers={answersOf(e.line, whoOf(e))}
                  askedByMe={whoOf(e).askedByMe}
                  onAnswer={(a, r) =>
                    a.act.type === "open" ? onOpen(e, found) : onAnswer([e], a, r)
                  }
                  onOpen={() => onOpen(e, found)}
                  tick={tickOf(e, found)}
                />
              ))}
            </ul>
          </section>
        ))
      )}
      <p className="num text-grey-5">{T.range(found.length > 0 ? 1 : 0, total, total)}</p>
    </div>
  );
}

/** A row of Hepsi (56): tick, the kind, the Brain, the sentence, how long; its answers under the pointer or the focus. */
function Row({
  entry,
  showBrain,
  colour,
  answers,
  askedByMe,
  onAnswer,
  onOpen,
  tick,
}: {
  entry: Entry;
  showBrain: boolean;
  colour: ReturnType<ReturnType<typeof useColours>>;
  answers: Answer[];
  askedByMe: boolean;
  onAnswer: (a: Answer, r?: RejectReason) => void;
  onOpen: () => void;
  tick?: { on: boolean; shown: boolean; onTick: (range: boolean) => void };
}) {
  const key = keyOf(entry);
  const hold = useHold(key);
  if (hold && hold.phase !== "failed")
    return (
      <li data-card={entry.id}>
        <Folded
          words={T.decided(hold.phase === "held" ? hold.decision : "")}
          hold={hold}
          onUndo={() => cancelHold(key)}
        />
      </li>
    );
  return (
    <li
      data-card={entry.id}
      className="group flex h-14 min-w-0 items-center gap-3 border-b border-grey-2 px-2 hover:bg-grey-1 focus-within:bg-grey-1"
    >
      {tick ? (
        <Tick {...tick} shown />
      ) : (
        <i aria-hidden="true" className="block size-4 flex-none" />
      )}
      <span className="lbl w-28 flex-none truncate text-yellow">{kindWord(entry.line)}</span>
      {showBrain && (
        <span className="w-40 flex-none">
          <BrainTag entry={entry} colour={colour} />
        </span>
      )}
      <BareButton
        onPress={onOpen}
        className="min-w-0 grow cursor-pointer truncate text-left text-name hover:underline"
      >
        {sentenceOf(entry.line, { askedByMe })}
      </BareButton>
      <span className="num flex-none text-grey-5 group-hover:hidden group-focus-within:hidden">
        {age(entry.line.created_at)}
      </span>
      <span className="hidden flex-none group-hover:block group-focus-within:block">
        <Answers answers={answers} onAnswer={onAnswer} size="S" />
      </span>
    </li>
  );
}
