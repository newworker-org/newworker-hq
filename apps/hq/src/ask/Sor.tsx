// Sor as a serbest window (sitting 1, B4): the field in the middle while nothing is asked, then the
// question, the working sign, the answer with a dot per source, a chip per file cited, and the paper of
// a source over the answer's right half. It is the one Ask store (ask/store.tsx): no second chat.
// SorHost (mounted once in the frame) opens it for the Brain the person is in, one window a Brain.

import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { MessageSquare, MessagesSquare } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { brainsQuery } from "../api/queries.js";
import { squareFill } from "../frame/Picker.js";
import { Icon } from "../shell/icons.js";
import { useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { type Win, type Windows, type WinPickBrain, windows } from "../ui/parts/Window.js";
import { Alive } from "../upload/Alive.js";
import { AnswerText, Dot } from "./answer/Answer.js";
import { inkOfDocument } from "./answer/colours.js";
import { Actions } from "./answer/Under.js";
import { nextMonthAt, parts } from "./format.js";
import { ProofView } from "./Proof.js";
import { openSor, sorId, sorRequest } from "./sorWindow.js";
import { type Ask, useAsk } from "./store.js";
import { Turn } from "./Turn.js";
import type { Turn as TurnData } from "./types.js";
import { phaseOf } from "./Working.js";

export const sor = {
  title: "Sor",
  placeholder: (name: string) => `${name} Beynine sor`,
  recent: "Son sorular",
  depth: "Normal",
  send: "Gönder",
  unknown: "Bunu bilmiyorum. Beyinde bu konuda bilgi yok.",
  team: "Araştırma ekibine sor",
  map: "Haritada gör",
  close: "Kapat",
  openChat: "Sohbeti aç",
  which: "Hangi Beyne?",
  steps: ["Ara", "Oku", "Yaz", "Denetle"],
  noChecked: "Kaynaklarla doğrulanmış bir cümle yok.",
  down: "Soru sorma şimdilik bekliyor. Yazdığınız burada duruyor.",
  budget: "Bu ayın bütçesi doldu. Soru sorma duruyor, yazdığınız burada duruyor.",
} as const;

/** How long a sentence stands alone before the next arrives. */
export const SENTENCE_MS = 420;
const PAPER_MS = 320;
/** The send button while there is text to send (yellow means: this will start work). */
const SEND_ON = "cursor-pointer bg-yellow text-night";

const calm = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The Brains asked, newest question first, at most three. Nothing asked: nothing. */
export function recentQuestions(ask: Ask): string[] {
  const out: string[] = [];
  for (const c of [...ask.conversations].sort((x, y) => y.last_at.localeCompare(x.last_at))) {
    if (c.title !== null && !out.includes(c.title)) out.push(c.title);
  }
  return out.slice(0, 3);
}

function Field({
  placeholder,
  disabled,
  big = false,
}: {
  placeholder: string;
  disabled: boolean;
  big?: boolean;
}) {
  const ask = useAsk();
  const text = ask.draft.trim() !== "";
  const can = text && !ask.busy && ask.asking === "ok" && !ask.loading && !disabled;
  const submit = () => {
    if (can) ask.send(ask.draft);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape" && ask.draft !== "") {
      // The first Esc empties the field; with it empty the window part's own Esc rules stand.
      event.preventDefault();
      event.stopPropagation();
      ask.setDraft("");
    }
  };
  return (
    <form
      data-field=""
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className={`flex h-12 flex-none items-stretch border border-grey-3 focus-within:border-grey-5 ${big ? "" : "bg-night"}`}
    >
      <input
        data-ask-field=""
        aria-label={placeholder}
        value={ask.draft}
        disabled={disabled}
        onChange={(event) => ask.setDraft(event.target.value)}
        onKeyDown={keys}
        placeholder={placeholder}
        autoComplete="off"
        className="min-w-0 flex-1 border-0 bg-transparent px-4 text-head text-paper outline-none placeholder:text-grey-5"
      />
      {/* The app has no depth to send yet (the question body has none): the word stands plain. */}
      <span className="flex flex-none items-center border-l border-grey-3 px-3.5 text-name text-grey-6">
        {sor.depth}
      </span>
      <button
        type="submit"
        aria-label={sor.send}
        aria-disabled={!can}
        className={`m-[7px] grid size-[34px] flex-none place-items-center ${can ? SEND_ON : "bg-grey-2 text-grey-5"}`}
      >
        <Icon name="up" />
      </button>
    </form>
  );
}

/** Ara · Oku · Yaz · Denetle from the steps the task reports; the running one in paper, with the blink. */
function Sign({ turn }: { turn: TurnData }) {
  const phase = phaseOf(turn.steps);
  return (
    <div role="status" aria-live="polite" data-working="" className="grid gap-2 text-name">
      <span className="flex flex-wrap gap-x-5 gap-y-1">
        {sor.steps.map((name, i) => {
          const on = phase.on.includes(i);
          return (
            <span
              key={name}
              data-on={on || undefined}
              className={`flex items-center gap-2 ${on ? "text-paper" : phase.done.includes(i) ? "text-grey-6" : "text-grey-5"}`}
            >
              {on && <Alive className="live-blink" />}
              {name}
            </span>
          );
        })}
      </span>
      <span className="text-paper">
        {phase.sentence}
        <span className="text-grey-5">…</span>
      </span>
    </div>
  );
}

/** A turn whose steps the generic Turn knows how to say (a question back, a refusal, a failure). */
const special = (t: TurnData) =>
  t.answer.ask_back !== null ||
  t.refusal === "no_access" ||
  t.answer.state === "failed" ||
  t.answer.state === "stopped" ||
  (t.waitEnded === true && t.answer.state === "working");

export type Paper = { answerId: string; n: number } | null;

function Asked({
  turn,
  arrive,
  paper,
  toggle,
  onTeam,
}: {
  turn: TurnData;
  arrive: boolean;
  paper: Paper;
  toggle: (answerId: string, n: number) => void;
  onTeam: () => void;
}) {
  const { answer } = turn;
  const p = parts(answer);
  const [shown, setShown] = useState(arrive ? 1 : p.bilinen.length);
  const [more, setMore] = useState(false);
  // The sentences arrive one by one; with less motion, all at once.
  useEffect(() => {
    if (shown >= p.bilinen.length) return;
    if (calm()) return setShown(p.bilinen.length);
    const timer = setTimeout(() => setShown((n) => n + 1), SENTENCE_MS);
    return () => clearTimeout(timer);
  }, [shown, p.bilinen.length]);
  const whole = shown >= p.bilinen.length;
  const open = (n: number) => toggle(answer.id, n);
  const files = answer.sources.filter(
    (s, i, all) => all.findIndex((o) => o.record_id === s.record_id) === i,
  );
  const lit =
    paper?.answerId === answer.id ? answer.sources.find((s) => s.n === paper.n) : undefined;
  return (
    <div data-answer={answer.id} className="flex flex-col gap-5">
      {p.notKnown ? (
        <div className="grid max-w-[62ch] justify-items-start gap-4">
          <p data-unknown="" className="font-sans text-head leading-[1.62] text-paper">
            {sor.unknown}
          </p>
          <Button label={sor.team} icon="go" onPress={onTeam} />
        </div>
      ) : (
        <>
          <AnswerText answer={answer} claims={p.bilinen.slice(0, shown)} open={open}>
            {p.bilinen.length === 0 && <p data-none-checked="">{sor.noChecked}</p>}
          </AnswerText>
          {whole && files.length > 0 && (
            <div data-chips="" className="flex flex-wrap gap-2">
              {files.map((s) => (
                <button
                  key={s.record_id}
                  type="button"
                  data-chip={s.n}
                  aria-pressed={lit?.record_id === s.record_id}
                  onClick={() => open(s.n)}
                  className={`flex h-7 max-w-full cursor-pointer items-center gap-2 border px-2.5 text-name text-grey-6 hover:text-paper ${lit?.record_id === s.record_id ? "border-paper text-paper" : "border-grey-3"}`}
                >
                  <Dot fill={inkOfDocument(answer, s.record_id).fill} />
                  <span className="truncate">{s.title}</span>
                </button>
              ))}
            </div>
          )}
          {whole && (
            <div className="[&>div]:ml-0">
              <Actions turn={turn} moreOpen={more} setMoreOpen={setMore} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PaperView({
  open,
  close,
  onMap,
}: {
  open: NonNullable<Paper>;
  close: () => void;
  onMap: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  // It slides in from the right in 320; with less motion it stands.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || calm() || typeof el.animate !== "function") return;
    el.animate([{ transform: "translateX(100%)" }, { transform: "none" }], {
      duration: PAPER_MS,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
  }, []);
  return (
    <aside
      ref={box}
      data-sor-paper=""
      aria-label="Kaynak"
      className="absolute inset-y-0 right-0 z-10 flex w-1/2 in-data-[grown]:w-100 flex-col border-l border-grey-3 bg-grey-1"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pr-14 pb-4">
        <ProofView answerId={open.answerId} n={open.n} />
      </div>
      <div className="absolute top-2 right-2">
        <Button kind="icon" label={sor.close} icon="close" onPress={close} />
      </div>
      <div className="flex flex-none justify-end border-t border-grey-3 px-6 py-3">
        <Button kind="main" label={sor.map} icon="go" onPress={onMap} />
      </div>
    </aside>
  );
}

/** What a window's body is: for a Brain it works on its conversation; at the HQ the field waits. */
export function SorBody({
  slug,
  name,
  claims,
  handed,
  first = null,
  store = windows,
}: {
  slug: string | null;
  name: string;
  claims?: number;
  handed?: { n: number; text: string };
  /** The paper open on arrival (the bench and the tests; a person opens it by pressing a dot). */
  first?: Paper;
  /** The windows this body stands in (the bench has its own). */
  store?: Windows;
}) {
  const ask = useAsk();
  const keyboard = useKeyboard();
  const navigate = useNavigate();
  const [paper, setPaper] = useState<Paper>(first);
  // A source open grows the window 400 to the left, where there is room; closed, it is given back.
  // Where there is no room the window keeps its size and the paper covers the right half.
  const id = sorId(slug);
  const shut = paper === null;
  useEffect(() => {
    store.resize(id, { grow: shut ? 0 : 400, side: "start" });
  }, [shut, store, id]);
  const scroller = useRef<HTMLDivElement>(null);
  const watched = useRef(new Set<string>());
  // The one store asks one Brain at a time: this window brings its own Brain forward when it is used.
  const mine = slug !== null && ask.brain === slug;
  // On arrival, and when the person comes back to it (a press or the focus), never by itself: two
  // windows of two Brains would otherwise take the one store from each other for ever.
  const take = () => {
    if (slug !== null && !mine) ask.chooseBrain(slug);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: on arrival only
  useEffect(take, []);
  const done = useRef(0);
  useEffect(() => {
    if (!handed || handed.text === "" || handed.n <= done.current || !mine) return;
    done.current = handed.n;
    if (!ask.send(handed.text)) ask.setDraft(handed.text);
  }, [handed, mine, ask]);
  const turns = mine ? ask.turns : [];
  for (const t of turns) if (t.answer.state === "working") watched.current.add(t.answer.id);
  const recent = useMemo(() => (mine ? recentQuestions(ask) : []), [mine, ask]);
  const count = turns.length;
  const last = turns.at(-1)?.answer.state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new turn or a finished one
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, last]);

  const toggle = (answerId: string, n: number) =>
    setPaper((now) => (now?.answerId === answerId && now.n === n ? null : { answerId, n }));
  const goMap = () => {
    if (slug !== null) void navigate({ to: "/brains/$slug", params: { slug } });
  };
  const team = () => void keyboard.run("send-agent");
  const paused =
    ask.asking === "model_down"
      ? sor.down
      : ask.asking === "budget_reached"
        ? ask.theirs
          ? `Bu ayın soru hakkı doldu. ${nextMonthAt(ask.today)} yeniden açılır.`
          : sor.budget
        : null;
  const placeholder = slug === null ? sor.which : sor.placeholder(name);
  const waiting = slug === null;
  const empty = turns.length === 0;

  return (
    <div
      data-sor-body={slug ?? "hq"}
      onPointerDownCapture={take}
      onFocusCapture={take}
      className="relative flex h-full min-h-0 flex-col overflow-hidden"
    >
      {empty ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-8 overflow-y-auto px-[60px] py-8">
          <div className="grid gap-4">
            {!waiting && (
              <p className="flex items-baseline gap-3 text-title leading-none font-medium">
                {name}
                {claims !== undefined && (
                  <span className="text-name font-normal text-grey-5">
                    {claims.toLocaleString("tr-TR")} bilgi
                  </span>
                )}
              </p>
            )}
            <Field placeholder={placeholder} disabled={waiting} big />
            {paused !== null && (
              <p role="status" className="text-name text-grey-6">
                {paused}
              </p>
            )}
          </div>
          {recent.length > 0 && (
            <div data-recent="" className="grid">
              <p className="lbl mb-2 text-grey-5">{sor.recent}</p>
              {recent.map((text) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => ask.send(text)}
                  className="flex h-12 cursor-pointer items-center gap-3 border-t border-grey-2 text-left text-head text-grey-6 last:border-b hover:text-paper"
                >
                  <Icon name="ask" size={16} className="flex-none text-grey-5" />
                  <span className="truncate">{text}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div
            ref={scroller}
            className="min-h-0 flex-1 overflow-y-auto px-12 py-8 [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
          >
            <div className="flex flex-col gap-8">
              {turns.map((turn) =>
                special(turn) ? (
                  <Turn
                    key={turn.answer.id}
                    turn={turn}
                    flagOpen={false}
                    setFlagOpen={() => {}}
                    onOpen={(n) => toggle(turn.answer.id, n)}
                  />
                ) : (
                  <div
                    key={turn.answer.id}
                    data-turn={turn.answer.id}
                    className="flex flex-col gap-6"
                  >
                    <p
                      data-question=""
                      className="w-fit max-w-[80%] self-end bg-grey-2 px-4 py-2.5 text-name leading-[1.5] break-words text-paper"
                    >
                      {turn.answer.question}
                    </p>
                    {turn.answer.state === "working" ? (
                      <Sign turn={turn} />
                    ) : (
                      <Asked
                        turn={turn}
                        arrive={watched.current.has(turn.answer.id)}
                        paper={paper}
                        toggle={toggle}
                        onTeam={team}
                      />
                    )}
                  </div>
                ),
              )}
            </div>
          </div>
          <div className="flex-none border-t border-grey-2 px-12 py-4">
            {paused !== null && (
              <p role="status" className="mb-2 text-name text-grey-6">
                {paused}
              </p>
            )}
            <Field placeholder={placeholder} disabled={waiting} />
          </div>
        </>
      )}
      {paper !== null && <PaperView open={paper} close={() => setPaper(null)} onMap={goMap} />}
    </div>
  );
}

/** The head's "Sohbeti aç": this Brain's chat page with this conversation open, and the window closes (sheet 02). */
export function OpenChat({ slug, store = windows }: { slug: string; store?: Windows }) {
  const ask = useAsk();
  const navigate = useNavigate();
  return (
    <Button
      kind="icon"
      size="M"
      glyph={MessagesSquare}
      label={sor.openChat}
      onPress={() => {
        // The one store asks one Brain at a time: its chat is this window's only when it is this Brain's.
        const c = ask.brain === slug ? ask.conversationId : null;
        void navigate({
          to: "/brains/$slug/sor",
          params: { slug },
          search: c === null ? {} : { c },
        });
        store.close(sorId(slug));
      }}
    />
  );
}

type PickBrain = WinPickBrain & { slug: string };

/** The one host: opens Sor on a request, one window a Brain, and the HQ's own with its picker. */
export function SorHost() {
  const here = useRouterState({
    select: (s) => /^\/brains\/([^/]+)/.exec(s.location.pathname)?.[1] ?? null,
  });
  const slugHere = here === null ? null : decodeURIComponent(here);
  const all = useQuery(brainsQuery).data?.brains;
  const heard = useRef(sorRequest.get().n);
  const [request, setRequest] = useState(sorRequest.get());
  useEffect(() => sorRequest.subscribe(() => setRequest(sorRequest.get())), []);
  const latest = useRef({ all, slugHere });
  latest.current = { all, slugHere };

  useEffect(() => {
    if (request.n <= heard.current) return;
    const brains = (all ?? []).filter((b) => !isClosedLife(b.life));
    const slug = request.slug ?? slugHere;
    const handed = { n: request.n, text: request.text };
    const picks: PickBrain[] = brains.map((b) => ({
      id: b.id,
      slug: b.slug,
      name: b.name,
      colour: colourOf(b.slug),
      fill: squareFill(b),
    }));
    if (slug === null) {
      heard.current = request.n;
      const win: Win = {
        id: sorId(null),
        icon: MessageSquare,
        title: sor.title,
        brain: null,
        pick: picks,
        // The Brain picker is open on arrival: a field of the window, read once by its chip.
        pickOpen: true,
        onPick: (id) => {
          const next = picks.find((b) => b.id === id);
          if (!next) return;
          // Picking turns the window into that Brain's Sor.
          windows.remove(sorId(null));
          openSor({ slug: next.slug, text: request.text });
        },
        size: { w: 720, h: 640, wl: 800, hl: 760 },
        body: <SorBody slug={null} name="" />,
      };
      windows.open(win);
      return;
    }
    const brain = brains.find((b) => b.slug === slug);
    // Not read yet: it waits for the list. A Brain that is not there is not asked.
    if (!brain) {
      if (all !== undefined) heard.current = request.n;
      return;
    }
    heard.current = request.n;
    windows.open({
      id: sorId(slug),
      icon: MessageSquare,
      title: sor.title,
      brain: { name: brain.name, colour: colourOf(brain.slug), fill: squareFill(brain) },
      walk: <OpenChat slug={slug} />,
      size: { w: 720, h: 640, wl: 800, hl: 760 },
      body: <SorBody slug={slug} name={brain.name} claims={brain.claims} handed={handed} />,
    });
  }, [request, all, slugHere]);
  return null;
}
