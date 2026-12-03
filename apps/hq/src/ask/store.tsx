// The one conversation, for both sizes. The panel and the Ask page read the same state here, so
// "Büyüt" and "Küçült" move between them and nothing is lost: the draft, which steps are open,
// which answer is selected, and where the person had scrolled to.
//
// Recorded data only (batch 3a): the data is a Recording (recordings.ts), and a new question gets
// a recorded answer after the three steps. Nothing is sent to the access service, and no model is
// called. A tap on a question back changes local state only: the route (POST .../pick) exists on
// the base, but the recorded ids are not in the database, so the call would only fail.

import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../api/client.js";
import { meQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { copyText } from "./format.js";
// Type only: the recordings are loaded by import() in development and tests, and in no other
// build (src/ask/production.test.ts holds that).
import type * as Recorded from "./recordings.js";
import type {
  Answer,
  Asking,
  Conversation,
  FlagReason,
  Recording,
  Starter,
  Step,
  Turn,
  TurnLine,
} from "./types.js";

/** How many older turns one "Daha eski" brings (ask.md section 7). */
export const PAGE_OF_TURNS = 50;
/** The newest turns shown whole. Older ones fold to one line (call C21). */
export const WHOLE_TURNS = 10;
/** How long the recorded engine takes for each of its three steps. Tests make it short. */
export const pace = { stepMs: 900 };

const clock = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Istanbul" });

const ME = { id: "00000000-0000-4000-8000-000000000001", name: "Örnek Kişi" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** What stands in the answer's 11 px line, besides what the answer itself says. */
type Local = { last?: "keep" | "flag" | "copy"; notSaved?: boolean };

export type Saved = { conversationId: string; answerId: string; text: string };

export type Ask = {
  /** The recording's name, for tests and for the report. */
  source: string;
  today: string;
  loading: boolean;
  asking: Asking;
  brainEmpty: boolean;
  starters: Starter[];
  conversations: Conversation[];
  saved: Saved[];
  conversationId: string | null;
  title: string;
  turns: Turn[];
  /** Production: no recorded answer is shown, only the turn lines the access service gives. */
  live: boolean;
  lines: TurnLine[];
  /** How many older turns are not loaded yet. */
  older: number;
  busy: boolean;
  draft: string;
  selected: string | null;
  openSteps: ReadonlySet<string>;
  openOld: ReadonlySet<string>;
  local: Readonly<Record<string, Local>>;
  /** The scroll place of the conversation, kept while it is not on screen. */
  place: { current: number | null };
  setDraft(text: string): void;
  /** Returns true when the question went. A paused or busy Ask takes nothing. */
  send(text: string): boolean;
  retry(answerId: string): void;
  newConversation(): void;
  openConversation(id: string): void;
  /** An answer of any conversation the screen holds, by its id. */
  answerOf(answerId: string): Answer | null;
  loadOlder(): void;
  select(answerId: string): void;
  move(by: 1 | -1): void;
  toggleSteps(answerId: string): void;
  toggleOld(answerId: string): void;
  keep(answerId: string): void;
  flag(answerId: string, reason: FlagReason): void;
  undo(answerId: string): void;
  copy(answerId: string): void;
  pick(answerId: string, n: number): void;
  /** The page that was open before the Ask page, for "Küçült". */
  lastPage: string;
};

const AskContext = createContext<Ask | null>(null);

export function useAsk(): Ask {
  const ask = useContext(AskContext);
  if (ask === null) throw new Error("useAsk needs an AskProvider above it");
  return ask;
}

/** The recording a link asks for. Only in development and tests. */
function fromAddress(search: string): { name: string; open: boolean } {
  if (!import.meta.env.DEV) return { name: "empty", open: false };
  const params = new URLSearchParams(search);
  return { name: params.get("ask") ?? "empty", open: params.get("open") === "1" };
}

/**
 * What a production build shows: nothing recorded. Asking waits (state 6 of ask.md, until the
 * engine comes in batch 3b), so the field keeps typed text with send off. The list of
 * conversations comes from the access service.
 */
function offline(): Recording {
  return {
    name: "live",
    today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }),
    asking: "model_down",
    brainEmpty: false,
    loading: false,
    markFails: false,
    conversations: [],
    currentId: null,
    turns: {},
    older: {},
    starters: [],
  };
}

export function AskProvider({ children }: { children: ReactNode }) {
  const panel = usePanel();
  const path = useLocation({ select: (l) => l.pathname });
  const searchStr = useLocation({ select: (l) => l.searchStr });
  const first = useRef(fromAddress(searchStr));
  const [rec, setRec] = useState<Recording>(offline);
  const recorded = useRef<typeof Recorded | null>(null);
  const [recordedConversations, setConversations] = useState(rec.conversations);
  const [byConversation, setByConversation] = useState(rec.turns);
  const [olderBy, setOlderBy] = useState(rec.older);
  const [conversationId, setConversationId] = useState(rec.currentId);

  // Development and tests only: load the recording. A production build drops this branch, and
  // with it every recorded answer.
  useEffect(() => {
    let alive = true;
    // The condition is written this way so the build drops the import() with it.
    if (import.meta.env.DEV) {
      void import("./recordings.js").then((module) => {
        if (!alive) return;
        recorded.current = module;
        const next = module.recording(first.current.name);
        setRec(next);
        setConversations(next.conversations);
        setByConversation(next.turns);
        setOlderBy(next.older);
        setConversationId(next.currentId);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  // Production: the list of conversations and a conversation's turn lines come from the C2 routes.
  const live = !import.meta.env.DEV;
  const slug = useQuery({ ...meQuery, enabled: live }).data?.own_brain?.slug;
  const listed = useQuery({
    queryKey: ["ask", "conversations", slug],
    queryFn: () => api.conversations(slug as string),
    enabled: live && slug !== undefined,
  }).data;
  const turned = useQuery({
    queryKey: ["ask", "turns", slug, conversationId],
    queryFn: () => api.turns(slug as string, conversationId as string),
    enabled: live && slug !== undefined && conversationId !== null,
  }).data;
  const conversations = live ? (listed?.conversations ?? []) : recordedConversations;
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [openSteps, setOpenSteps] = useState<ReadonlySet<string>>(new Set());
  const [openOld, setOpenOld] = useState<ReadonlySet<string>>(new Set());
  const [local, setLocal] = useState<Record<string, Local>>({});
  const place = useRef<number | null>(null);
  const counter = useRef(9000);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const latest = useRef({ panelOpen: panel.state.open, path, markReady: panel.markReady });
  latest.current = { panelOpen: panel.state.open, path, markReady: panel.markReady };

  const turns = (conversationId !== null ? byConversation[conversationId] : undefined) ?? [];
  const older = (conversationId !== null ? olderBy[conversationId] : undefined) ?? [];
  const busy = turns.some((t) => t.answer.state === "working");
  const newest = turns.at(-1)?.answer.id ?? null;
  const current =
    selected !== null && turns.some((t) => t.answer.id === selected) ? selected : newest;

  // The page before the Ask page, so "Küçült" goes back to it.
  const lastPage = useRef("/");
  if (path !== "/ask") lastPage.current = path;

  const changeTurn = useCallback(
    (conversation: string, answerId: string, change: (t: Turn) => Turn) => {
      setByConversation((all) => ({
        ...all,
        [conversation]: (all[conversation] ?? []).map((t) =>
          t.answer.id === answerId ? change(t) : t,
        ),
      }));
    },
    [],
  );

  /** The three steps, a step each time, and then the recorded answer. */
  const run = useCallback(
    (
      conversation: string,
      answerId: string,
      question: string,
      turn: number,
      asked_at: string,
      id: number,
    ) => {
      const sample = recorded.current?.sampleAnswer;
      if (sample === undefined) return;
      const done = sample(id, conversation, turn, question, asked_at, rec.brainEmpty);
      const total = done.steps.length;
      const wait = (ms: number, then: () => void) => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          then();
        }, ms);
        timers.current.add(timer);
      };
      const step = (i: number) =>
        wait(pace.stepMs, () => {
          if (i < total - 1) {
            changeTurn(conversation, answerId, (t) => ({
              ...t,
              steps: done.steps.slice(0, i + 1) as Step[],
            }));
            step(i + 1);
            return;
          }
          changeTurn(conversation, answerId, (t) => ({ ...done, unsaved: t.unsaved }));
          // A finished answer never opens the panel by itself. It only marks "Sor".
          if (!latest.current.panelOpen && latest.current.path !== "/ask")
            latest.current.markReady();
        });
      step(0);
    },
    [changeTurn, rec.brainEmpty],
  );

  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );

  const send = useCallback(
    (text: string): boolean => {
      const question = text.trim();
      if (question === "" || busy || rec.asking !== "ok" || rec.loading) return false;
      const sampleAnswer = recorded.current?.sampleAnswer;
      if (sampleAnswer === undefined) return false;
      const id = ++counter.current;
      let conversation = conversationId;
      if (conversation === null) {
        conversation = uuid(id + 1000);
        const line: Conversation = {
          id: conversation,
          day: rec.today,
          started_at: `${rec.today}T${clock()}+03:00`,
          last_at: `${rec.today}T${clock()}+03:00`,
          turns: 1,
          title: question,
          mine: true,
        };
        setConversations((all) => [line, ...all]);
        setConversationId(conversation);
      } else {
        setConversations((all) =>
          all.map((c) => (c.id === conversation ? { ...c, turns: c.turns + 1 } : c)),
        );
      }
      const existing = byConversation[conversation] ?? [];
      const turn = (existing.at(-1)?.answer.turn ?? 0) + 1 + (olderBy[conversation]?.length ?? 0);
      const asked_at = `${rec.today}T${clock()}+03:00`;
      const answer: Answer = {
        ...sampleAnswer(id, conversation, turn, question, asked_at, rec.brainEmpty).answer,
        state: "working",
        known: [],
        thinking: [],
        sources: [],
        ms_total: null,
        found: true,
      };
      setByConversation((all) => ({
        ...all,
        [conversation]: [...(all[conversation] ?? []), { answer, steps: [] }],
      }));
      setSelected(answer.id);
      setDraft("");
      place.current = null;
      run(conversation, answer.id, question, turn, asked_at, id);
      return true;
    },
    [
      busy,
      byConversation,
      conversationId,
      olderBy,
      rec.asking,
      rec.brainEmpty,
      rec.loading,
      rec.today,
      run,
    ],
  );

  const retry = useCallback(
    (answerId: string) => {
      if (conversationId === null || busy) return;
      const turn = turns.find((t) => t.answer.id === answerId);
      if (turn === undefined) return;
      changeTurn(conversationId, answerId, (t) => ({
        ...t,
        steps: [],
        answer: { ...t.answer, state: "working" },
      }));
      run(
        conversationId,
        answerId,
        turn.answer.question,
        turn.answer.turn ?? 1,
        turn.answer.asked_at,
        ++counter.current,
      );
    },
    [busy, changeTurn, conversationId, run, turns],
  );

  const setLast = (answerId: string, last: Local["last"], notSaved = false) =>
    setLocal((all) => ({ ...all, [answerId]: { last, notSaved } }));

  const findAnswer = (answerId: string): [string, Turn] | null => {
    for (const [conversation, list] of Object.entries(byConversation)) {
      const turn = list.find((t) => t.answer.id === answerId);
      if (turn) return [conversation, turn];
    }
    return null;
  };

  const markView = (kind: "keep" | "flag", answerId: string, reason: FlagReason | null) => ({
    id: uuid(++counter.current),
    kind,
    reason,
    answer_id: answerId,
    claim_id: null,
    by: ME,
    at: `${rec.today}T${clock()}+03:00`,
    undone_at: null,
  });

  const keep = (answerId: string) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    const [conversation, turn] = found;
    if (turn.answer.kept !== null) {
      changeTurn(conversation, answerId, (t) => ({ ...t, answer: { ...t.answer, kept: null } }));
      setLast(answerId, undefined);
      return;
    }
    if (rec.markFails) {
      setLast(answerId, "keep", true);
      return;
    }
    changeTurn(conversation, answerId, (t) => ({
      ...t,
      answer: { ...t.answer, kept: markView("keep", answerId, null) },
    }));
    setLast(answerId, "keep");
  };

  const flag = (answerId: string, reason: FlagReason) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    if (rec.markFails) {
      setLast(answerId, "flag", true);
      return;
    }
    changeTurn(found[0], answerId, (t) => ({
      ...t,
      answer: { ...t.answer, flags: [...t.answer.flags, markView("flag", answerId, reason)] },
    }));
    setLast(answerId, "flag");
  };

  const undo = (answerId: string) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    const [conversation, turn] = found;
    const wasFlag =
      local[answerId]?.last === "flag" ||
      (turn.answer.kept === null && turn.answer.flags.length > 0);
    changeTurn(conversation, answerId, (t) =>
      wasFlag
        ? { ...t, answer: { ...t.answer, flags: t.answer.flags.slice(0, -1) } }
        : { ...t, answer: { ...t.answer, kept: null } },
    );
    setLast(answerId, undefined);
  };

  const copy = (answerId: string) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    try {
      void navigator.clipboard?.writeText(copyText(found[1].answer)).catch(() => {});
    } catch {
      // No clipboard: the line still says what was asked.
    }
    setLast(answerId, "copy");
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setLocal((all) => (all[answerId]?.last === "copy" ? { ...all, [answerId]: {} } : all));
    }, 1400);
    timers.current.add(timer);
  };

  const pick = (answerId: string, n: number) => {
    const found = findAnswer(answerId);
    const back = found?.[1].answer.ask_back;
    if (!found || !back?.open || back.picked !== null) return;
    if (!back.choices.some((c) => c.n === n)) return;
    changeTurn(found[0], answerId, (t) => ({
      ...t,
      answer: {
        ...t.answer,
        ask_back: {
          ...back,
          picked: n,
          picked_at: `${rec.today}T${clock()}+03:00`,
          open: false,
        },
      },
    }));
  };

  const toggle = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  const loadOlder = () => {
    if (conversationId === null || older.length === 0) return;
    const more = older.slice(-PAGE_OF_TURNS);
    setOlderBy((all) => ({ ...all, [conversationId]: older.slice(0, older.length - more.length) }));
    setByConversation((all) => ({
      ...all,
      [conversationId]: [...more, ...(all[conversationId] ?? [])],
    }));
  };

  const openConversation = (id: string) => {
    setConversationId(id);
    setSelected(null);
    place.current = null;
  };

  // A question handed over from "Git" is an ordinary ask. Each opening of the panel hands over once.
  const handed = useRef(new Set<number>());
  const entry = panel.state.current;
  useEffect(() => {
    if (entry?.kind !== "conversation" || entry.payload.text === "" || handed.current.has(entry.id))
      return;
    handed.current.add(entry.id);
    // Asking waits (paused, or no engine yet): the text goes in the field and stays there.
    if (!send(entry.payload.text)) setDraft(entry.payload.text);
  }, [entry, send]);

  // A link for a recording may open the panel (development and tests only).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !first.current.open) return;
    opened.current = true;
    if (path !== "/ask") panel.open("conversation", { text: "" });
  }, [panel, path]);

  const saved = useMemo<Saved[]>(
    () =>
      Object.entries(byConversation).flatMap(([conversation, list]) =>
        list
          .filter((t) => t.answer.kept !== null)
          .map((t) => ({
            conversationId: conversation,
            answerId: t.answer.id,
            text: t.answer.question,
          })),
      ),
    [byConversation],
  );

  const liveTitle = live ? turned?.turns[0]?.question : undefined;
  const title = turns[0]?.answer.question ?? older[0]?.answer.question ?? liveTitle ?? "Konuşma";
  const ask: Ask = {
    source: rec.name,
    today: rec.today,
    loading: rec.loading,
    asking: rec.asking,
    brainEmpty: rec.brainEmpty,
    starters: rec.starters,
    conversations,
    saved,
    conversationId,
    title: conversationId === null ? "Konuşma" : title,
    turns,
    live,
    lines: live ? (turned?.turns ?? []) : [],
    older: live ? (turned?.older ?? 0) : older.length,
    busy,
    draft,
    selected: current,
    openSteps,
    openOld,
    local,
    place,
    setDraft,
    send,
    retry,
    newConversation: () => {
      if (busy) return;
      setConversationId(null);
      setSelected(null);
      place.current = null;
    },
    openConversation,
    answerOf: (answerId) => findAnswer(answerId)?.[1].answer ?? null,
    loadOlder,
    select: setSelected,
    move: (by) => {
      const at = turns.findIndex((t) => t.answer.id === current);
      const next = turns[Math.min(turns.length - 1, Math.max(0, at + by))];
      if (next) setSelected(next.answer.id);
    },
    toggleSteps: (id) => setOpenSteps((s) => toggle(s, id)),
    toggleOld: (id) => setOpenOld((s) => toggle(s, id)),
    keep,
    flag,
    undo,
    copy,
    pick,
    lastPage: lastPage.current,
  };
  return <AskContext.Provider value={ask}>{children}</AskContext.Provider>;
}
