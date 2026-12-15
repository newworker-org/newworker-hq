// The one conversation, for both sizes. The panel and the Ask page read the same state here, so
// "Büyüt" and "Küçült" move between them and nothing is lost: the draft, which steps are open,
// which answer is selected, and where the person had scrolled to.
//
// Development and tests (batch 3a): the data is a Recording (recordings.ts), and a new question gets
// a recorded answer after the three steps. Nothing is sent to the access service, and no model is
// called. A tap on a question back changes local state only: the route (POST .../pick) exists on
// the base, but the recorded ids are not in the database, so the call would only fail.
//
// A production build (batch 3b) holds no recorded data and asks the access service: POST ask, then
// GET answers/:id about once a second until the answer is no longer "working", with its task's steps
// from GET tasks/:id/steps; the starters from GET starters; keep, flag and undo through POST marks.
// A refusal of 503 model_down or 429 budget_reached pauses asking (states 6 and 7), and the typed
// text stays in the field. A tap on a question back goes to POST pick; the screen then asks for the newest turn
// about once a second (up to two minutes) and follows the turn that comes after it like an answer. If none comes
// (the switch tap_next_turn in config/ask.yaml is off, and the screen cannot see it), the wait ends with "Tekrar dene".

import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { ApiFailure, api, failureCode } from "../api/client.js";
import { meQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { copyText } from "./format.js";
// Type only: the recordings are loaded by import() in development and tests, and in no other
// build (src/ask/production.test.ts holds that).
import type * as Recorded from "./recordings.js";
import { isSorPage } from "./sorWindow.js";
import type {
  Answer,
  Asking,
  Conversation,
  FlagReason,
  Lost,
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
/**
 * How long the recorded engine takes for each of its three steps, and how often a production build
 * asks for a working answer (about once a second, api.md). Tests make them short.
 */
export const pace = { stepMs: 900, pollMs: 1000, pauseMs: 30_000 };
/** A production build stops asking for an answer that is still working after this long. */
export const POLL_LIMIT_MS = 10 * 60 * 1000;
/** Tests make the limit short. */
export const pollLimit = { ms: POLL_LIMIT_MS };
/**
 * After a tap, a production build waits this long for the next turn to appear (A3). When none comes (the switch
 * tap_next_turn is off, or nothing runs the loop), the turn it showed stops waiting and offers "Tekrar dene".
 */
export const TAP_LIMIT_MS = 2 * 60 * 1000;
/** Tests make the limit short. */
export const tapLimit = { ms: TAP_LIMIT_MS };
/** The id of the turn shown while the next turn after a tap is awaited. It is replaced by the real one. */
const WAITING = "tap-next-";

/** The plain line a turn ends with when following it is refused (spot check sc2, point 3). */
export const LOST: Record<Lost, string> = {
  not_signed_in: "Oturumun süresi doldu. Yeniden giriş yapın.",
  not_allowed: "Bu Beyin'de bu cevabı görme izniniz yok.",
  not_found: "Bu cevap artık yok.",
};
/** Said under the conversation when a new question waits for the one before it (one paid ask at a time). */
export const STILL_WORKING = "Önceki soru hâlâ cevaplanıyor. Yazdığınız burada duruyor.";
/** Said when the screen could not look whether the question before it still runs: nothing was asked. */
export const NO_LOOK = "Önceki soruya bakılamadı. Yazdığınız burada duruyor, yeniden deneyin.";

function lostOf(error: unknown): Lost | null {
  const code = failureCode(error);
  return code === "not_found" || code === "not_allowed" || code === "not_signed_in" ? code : null;
}

/** A turn whose paid task may still be queued or running: working, and not refused (a wait that ran out counts). */
const mayRun = (t: Turn) => t.answer.state === "working" && t.lost === undefined;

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
  /** One short sentence when a new question waits for the previous one, else null. */
  notice: string | null;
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
  /** Takes back the last mark; `kind` names which one when both a keep and a flag stand. */
  undo(answerId: string, kind?: "keep" | "flag"): void;
  copy(answerId: string): void;
  pick(answerId: string, n: number): void;
  /** The Brain the field asks, by slug: the one picked, else the person's own. */
  brain: string | undefined;
  /** Picks the Brain to ask. A new conversation starts; while an answer runs nothing changes. */
  chooseBrain(slug: string): void;
  /**
   * C2.4: a customer asks in their own frame. Their one Brain, no picker, no marks (keep and flag stay ours), no
   * money words. The service holds the same lines (auth/face.ts); the screen only leaves out what it would refuse.
   */
  theirs: boolean;
};

/** The one conversation's context; the bench gives a window its own recorded Ask through it. */
export const AskContext = createContext<Ask | null>(null);

/** The conversation when one is above, else null: for a place that may stand outside an AskProvider. */
export function useAskIfAny(): Ask | null {
  return useContext(AskContext);
}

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
 * What a production build starts from: nothing recorded. Asking is on; the access service says
 * when it waits (503 model_down, 429 budget_reached), and then the field keeps the typed text. The
 * conversations, the starters and every answer come from the access service.
 */
function offline(): Recording {
  return {
    name: "live",
    today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }),
    asking: "ok",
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

/** A turn on its way: working, nothing known yet. */
function workingAnswer(
  id: string,
  taskId: string,
  conversation: string,
  turn: number,
  question: string,
): Answer {
  return {
    id,
    task_id: taskId,
    conversation_id: conversation,
    turn,
    question,
    asked_by: null,
    asked_at: new Date().toISOString(),
    state: "working",
    known: [],
    thinking: [],
    unchecked: [],
    found: true,
    sources: [],
    ms_total: null,
    oldest_fact: null,
    level: 1,
    seen: 0,
    used: 0,
    searched: null,
    cost_usd: 0,
    from_kept: false,
    kept: null,
    changed_at: null,
    flags: [],
    ask_back: null,
  };
}

/**
 * `slug` fixes the Brain asked (the customer's frame: their one Brain, and no GET me). `theirs` is the customer's
 * own Sor (C2.4).
 */
export function AskProvider({
  children,
  slug: fixed,
  theirs = false,
}: {
  children: ReactNode;
  slug?: string;
  theirs?: boolean;
}) {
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
  // The Brain asked: the one picked in the field, else the person's own (GET me).
  const ownSlug = useQuery({ ...meQuery, enabled: fixed === undefined }).data?.own_brain?.slug;
  const [chosen, setChosen] = useState<string | null>(null);
  const brain = fixed ?? chosen ?? ownSlug;
  const slug = live ? brain : undefined;
  const listed = useQuery({
    queryKey: ["ask", "conversations", slug],
    queryFn: () => api.conversations(slug as string),
    enabled: live && slug !== undefined,
  }).data;
  const turnsQuery = useQuery({
    queryKey: ["ask", "turns", slug, conversationId],
    queryFn: () => api.turns(slug as string, conversationId as string),
    enabled: live && slug !== undefined && conversationId !== null,
    retry: false,
  });
  const turned = turnsQuery.data;
  // A person sees only their own chats, nobody else's, not even as a count. Live: only what the
  // server marks as mine. Recorded (dev) samples: a line without `mine` counts as mine, so the
  // samples keep showing; this never applies to the live list.
  const conversations = (live ? (listed?.conversations ?? []) : recordedConversations).filter(
    (c) => (live ? c.mine === true : c.mine !== false),
  );
  const liveStarters = useQuery({
    queryKey: ["ask", "starters", slug],
    queryFn: () => api.starters(slug as string),
    enabled: live && slug !== undefined,
  }).data;
  const queries = useQueryClient();
  const [liveAsking, setLiveAsking] = useState<Asking>("ok");
  /** A question on its way to POST ask: nothing more goes until it is answered. */
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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
  // A turn whose wait ran out no longer holds the field: "Tekrar dene" asks again.
  const busy = sending || turns.some((t) => t.answer.state === "working" && t.waitEnded !== true);
  const newest = turns.at(-1)?.answer.id ?? null;
  const current =
    selected !== null && turns.some((t) => t.answer.id === selected) ? selected : newest;

  // The page before the Ask page, so "Küçült" goes back to it.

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
          if (!latest.current.panelOpen && !isSorPage(latest.current.path))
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

  /**
   * Production: asks for the answer about once a second, and for its task's new steps, until the
   * answer is no longer working (or ten minutes passed). A call that fails is asked again next time.
   */
  const follow = useCallback(
    (brain: string, conversation: string, answerId: string, taskId: string) => {
      const started = Date.now();
      let after = 0;
      let steps: Step[] = [];
      const again = () => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          void once();
        }, pace.pollMs);
        timers.current.add(timer);
      };
      const once = async () => {
        try {
          const more = await api.steps(brain, taskId, after);
          if (more.steps.length > 0) {
            steps = [...steps, ...more.steps];
            after = more.steps.at(-1)?.n ?? after;
          }
          const { answer } = await api.answer(brain, answerId);
          changeTurn(conversation, answerId, (t) => ({ ...t, answer, steps }));
          if (answer.state !== "working") {
            if (!latest.current.panelOpen && !isSorPage(latest.current.path))
              latest.current.markReady();
            void queries.invalidateQueries({ queryKey: ["ask", "conversations", brain] });
            return;
          }
        } catch (error) {
          const lost = lostOf(error);
          if (lost !== null) {
            // The turn ends with a plain line and frees the field (spot check sc2, point 3).
            changeTurn(conversation, answerId, (t) => ({ ...t, waitEnded: true, lost }));
            return;
          }
        }
        if (Date.now() - started < pollLimit.ms) again();
        else changeTurn(conversation, answerId, (t) => ({ ...t, waitEnded: true }));
      };
      again();
    },
    [changeTurn, queries],
  );

  /**
   * The one money rule (page 4b, task 1): while a paid task of this conversation may still be queued or running
   * (also after its wait ran out, and the turn awaited after a tap), nothing posts another ask. send and retry both
   * ask this first. It looks once at that turn: "following" when it still runs (the screen follows it again),
   * "shown" when it ended meanwhile (the screen now shows how it ended), "free" when no turn can still be answered.
   */
  const settle = useCallback(
    async (
      brain: string,
      conversation: string,
      list: Turn[],
    ): Promise<"free" | "shown" | "following" | "unknown"> => {
      /** Shows a turn the server holds in place of `replacing` (or after the others), and follows it. */
      const adopt = async (answerId: string, replacing?: string) => {
        const { answer } = await api.answer(brain, answerId);
        setByConversation((all) => ({
          ...all,
          [conversation]: [
            ...(all[conversation] ?? []).filter((t) => t.answer.id !== replacing),
            { answer, steps: [] },
          ],
        }));
        setSelected(answer.id);
        void queries.invalidateQueries({ queryKey: ["ask", "conversations", brain] });
        follow(brain, conversation, answer.id, answer.task_id);
        return answer.state === "working" ? "following" : "shown";
      };
      const open = list.find(mayRun);
      if (open === undefined) {
        // No turn asked in this tab may run. The conversation may still have one (opened from the history, or
        // after a reload): its newest turn says so.
        try {
          const line = (await api.turns(brain, conversation, 1)).turns[0];
          if (line === undefined || line.state !== "working") return "free";
          if (list.some((t) => t.answer.id === line.answer_id)) return "free";
          return await adopt(line.answer_id);
        } catch (error) {
          return lostOf(error) !== null ? "free" : "unknown";
        }
      }
      const id = open.answer.id;
      try {
        if (id.startsWith(WAITING)) {
          // After a tap: the engine's next turn may be queued already. Look for it before anything is asked.
          const line = (await api.turns(brain, conversation, 1)).turns[0];
          if (line === undefined || line.turn < (open.answer.turn ?? 1)) {
            // None came, so none is queued: asking again makes the real next turn.
            setByConversation((all) => ({
              ...all,
              [conversation]: (all[conversation] ?? []).filter((t) => t.answer.id !== id),
            }));
            return "free";
          }
          return await adopt(line.answer_id, id);
        }
        const { answer } = await api.answer(brain, id);
        changeTurn(conversation, id, ({ waitEnded: _, ...t }) => ({ ...t, answer }));
        follow(brain, conversation, id, open.answer.task_id);
        return answer.state === "working" ? "following" : "shown";
      } catch (error) {
        const lost = lostOf(error);
        if (lost !== null) {
          changeTurn(conversation, id, (t) => ({ ...t, waitEnded: true, lost }));
          return "free";
        }
        // After a tap nothing can be followed: say plainly that the look failed, and ask nothing.
        if (id.startsWith(WAITING)) return "unknown";
        // Not known: the task may still run, so it is followed again and nothing is asked.
        changeTurn(conversation, id, ({ waitEnded: _, ...t }) => t);
        follow(brain, conversation, id, open.answer.task_id);
        return "following";
      }
    },
    [changeTurn, follow, queries],
  );

  /** Production: the question goes to POST ask; the turn shows at once, working, and is followed. */
  const sendLive = useCallback(
    (question: string): boolean => {
      if (slug === undefined) return false;
      const brain = slug;
      setSending(true);
      api
        .ask(brain, {
          question,
          ...(conversationId === null ? {} : { conversation_id: conversationId }),
        })
        .then((reply) => {
          const answer = workingAnswer(
            reply.answer_id,
            reply.task_id,
            reply.conversation_id,
            reply.turn,
            question,
          );
          setByConversation((all) => ({
            ...all,
            [reply.conversation_id]: [...(all[reply.conversation_id] ?? []), { answer, steps: [] }],
          }));
          setConversationId(reply.conversation_id);
          setSelected(reply.answer_id);
          setDraft((now) => (now.trim() === question ? "" : now));
          place.current = null;
          setLiveAsking("ok");
          if (reply.turn === 1) {
            void queries.invalidateQueries({ queryKey: ["ask", "conversations", brain] });
          }
          follow(brain, reply.conversation_id, reply.answer_id, reply.task_id);
        })
        .catch((error: unknown) => {
          const code = failureCode(error);
          if (code === "model_down" || code === "budget_reached") {
            setLiveAsking(code);
            // The pause lifts after a while, so the next Gönder tries again (a key set, a cap raised).
            const timer = setTimeout(() => {
              timers.current.delete(timer);
              setLiveAsking("ok");
            }, pace.pauseMs);
            timers.current.add(timer);
          }
          // The typed text stays: it goes back in the field when the field is empty.
          setDraft((now) => (now.trim() === "" ? question : now));
        })
        .finally(() => setSending(false));
      return true;
    },
    [conversationId, follow, queries, slug],
  );

  const asking = live ? liveAsking : rec.asking;

  // The sentence goes once the question before it no longer runs (or another conversation is open).
  useEffect(() => {
    if (!turns.some((t) => t.answer.state === "working" && t.waitEnded !== true)) setNotice(null);
  }, [turns]);

  // Coming back to the window lifts a pause at once: the next Gönder asks the access service again.
  useEffect(() => {
    if (!live || liveAsking === "ok") return;
    const lift = () => setLiveAsking("ok");
    window.addEventListener("focus", lift);
    return () => window.removeEventListener("focus", lift);
  }, [liveAsking]);

  const send = useCallback(
    (text: string): boolean => {
      const question = text.trim();
      if (question === "" || busy || asking !== "ok" || rec.loading) return false;
      if (live) {
        if (slug === undefined || conversationId === null) return sendLive(question);
        const [brain, conversation] = [slug, conversationId];
        setSending(true);
        setNotice(null);
        void settle(brain, conversation, turns).then((now) => {
          setSending(false);
          if (now === "free" || now === "shown") return void sendLive(question);
          // The question before it still runs (or could not be looked at): say so, and keep the typed text.
          setNotice(now === "following" ? STILL_WORKING : NO_LOOK);
          setDraft((text) => (text.trim() === "" ? question : text));
        });
        return true;
      }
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
      asking,
      busy,
      byConversation,
      conversationId,
      olderBy,
      rec.brainEmpty,
      rec.loading,
      rec.today,
      run,
      sendLive,
      settle,
      slug,
      turns,
    ],
  );

  const retry = useCallback(
    (answerId: string) => {
      if (conversationId === null || busy) return;
      const turn = turns.find((t) => t.answer.id === answerId);
      if (turn === undefined) return;
      if (live) {
        // Asking again is a new turn of the same question (call), and only when no task of this conversation can
        // still be answered: a wait that ran out is followed again, a tap's next turn is looked up first.
        if (slug === undefined || asking !== "ok") return;
        const [brain, conversation] = [slug, conversationId];
        setSending(true);
        setNotice(null);
        void settle(brain, conversation, turns).then((now) => {
          setSending(false);
          if (now === "free") sendLive(turn.answer.question);
          if (now === "unknown") setNotice(NO_LOOK);
        });
        return;
      }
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
    [asking, busy, changeTurn, conversationId, run, sendLive, settle, slug, turns],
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

  /** Production: a keep, a flag or an undo is stored by the access service; a refusal says "not saved". */
  const stored = (
    answerId: string,
    last: "keep" | "flag",
    call: () => Promise<{ mark: Answer["flags"][number] }>,
    apply: (t: Turn, mark: Answer["flags"][number]) => Turn,
  ) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    call()
      .then(({ mark }) => {
        changeTurn(found[0], answerId, (t) => apply(t, mark));
        setLast(answerId, mark.undone_at === null ? last : undefined);
      })
      .catch(() => setLast(answerId, last, true));
  };

  const keep = (answerId: string) => {
    const found = findAnswer(answerId);
    if (found === null) return;
    const [conversation, turn] = found;
    if (live && slug !== undefined) {
      const brain = slug;
      const kept = turn.answer.kept;
      if (kept !== null) {
        stored(
          answerId,
          "keep",
          () => api.undoMark(brain, kept.id),
          (t) => ({ ...t, answer: { ...t.answer, kept: null } }),
        );
      } else {
        stored(
          answerId,
          "keep",
          () => api.mark(brain, { kind: "keep", answer_id: answerId }),
          (t, mark) => ({ ...t, answer: { ...t.answer, kept: mark } }),
        );
      }
      return;
    }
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
    if (live && slug !== undefined) {
      const brain = slug;
      stored(
        answerId,
        "flag",
        () => api.mark(brain, { kind: "flag", reason, answer_id: answerId }),
        (t, mark) => ({ ...t, answer: { ...t.answer, flags: [...t.answer.flags, mark] } }),
      );
      return;
    }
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

  const undo = (answerId: string, kind?: "keep" | "flag") => {
    const found = findAnswer(answerId);
    if (found === null) return;
    const [conversation, turn] = found;
    const wasFlag =
      kind !== undefined
        ? kind === "flag"
        : local[answerId]?.last === "flag" ||
          (turn.answer.kept === null && turn.answer.flags.length > 0);
    if (live && slug !== undefined) {
      const brain = slug;
      const mark = wasFlag ? turn.answer.flags.at(-1) : turn.answer.kept;
      if (!mark) return;
      stored(
        answerId,
        wasFlag ? "flag" : "keep",
        () => api.undoMark(brain, mark.id),
        (t) =>
          wasFlag
            ? {
                ...t,
                answer: { ...t.answer, flags: t.answer.flags.filter((f) => f.id !== mark.id) },
              }
            : { ...t, answer: { ...t.answer, kept: null } },
      );
      return;
    }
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

  /**
   * Production: a tap goes to POST pick, which stores the choice and nothing else. The screen then follows the next
   * turn like an answer: it asks for the newest turn about once a second until one above this appears (A3).
   * A choice is sent once (a second click while it is on its way is not sent).
   */
  const tapping = useRef(new Set<string>());
  const followNext = useCallback(
    (brain: string, conversation: string, from: Turn) => {
      const waitId = `${WAITING}${from.answer.id}`;
      const waiting = workingAnswer(
        waitId,
        "",
        conversation,
        (from.answer.turn ?? 1) + 1,
        from.answer.question,
      );
      setByConversation((all) => ({
        ...all,
        [conversation]: [
          ...(all[conversation] ?? []).filter((t) => t.answer.id !== waitId),
          { answer: waiting, steps: [] },
        ],
      }));
      setSelected(waitId);
      const started = Date.now();
      const again = () => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          void once();
        }, pace.pollMs);
        timers.current.add(timer);
      };
      const once = async () => {
        try {
          const { turns: newest } = await api.turns(brain, conversation, 1);
          const line = newest[0];
          if (line !== undefined && line.turn > (from.answer.turn ?? 1)) {
            const { answer } = await api.answer(brain, line.answer_id);
            setByConversation((all) => ({
              ...all,
              [conversation]: [
                ...(all[conversation] ?? []).filter((t) => t.answer.id !== waitId),
                { answer, steps: [] },
              ],
            }));
            setSelected(answer.id);
            void queries.invalidateQueries({ queryKey: ["ask", "conversations", brain] });
            if (answer.state === "working") follow(brain, conversation, answer.id, answer.task_id);
            return;
          }
        } catch (error) {
          const lost = lostOf(error);
          if (lost !== null) {
            // The waiting turn must not stay "working" for ever: it ends with a plain line.
            changeTurn(conversation, waitId, (t) => ({ ...t, waitEnded: true, lost }));
            return;
          }
        }
        if (Date.now() - started < tapLimit.ms) again();
        else changeTurn(conversation, waitId, (t) => ({ ...t, waitEnded: true }));
      };
      again();
    },
    [changeTurn, follow, queries],
  );

  const pick = (answerId: string, n: number) => {
    const found = findAnswer(answerId);
    const back = found?.[1].answer.ask_back;
    if (!found || !back?.open || back.picked !== null) return;
    if (!back.choices.some((c) => c.n === n)) return;
    if (live && slug !== undefined) {
      if (tapping.current.has(answerId)) return;
      tapping.current.add(answerId);
      const brain = slug;
      const [conversation, turn] = found;
      const mark = (view: NonNullable<Answer["ask_back"]>) =>
        changeTurn(conversation, answerId, (t) => ({
          ...t,
          answer: { ...t.answer, ask_back: view },
        }));
      mark({ ...back, picked: n, open: false });
      api
        .pick(brain, answerId, n)
        .then((reply) => {
          mark(reply.ask_back);
          followNext(brain, conversation, turn);
        })
        .catch((error: unknown) => {
          const code = failureCode(error);
          if (code === "already_tapped" || code === "not_a_question_back") {
            // Someone tapped, or a newer turn came: read the turn again, and follow what came after it.
            void api
              .answer(brain, answerId)
              .then(({ answer }) => {
                changeTurn(conversation, answerId, (t) => ({ ...t, answer }));
                followNext(brain, conversation, { ...turn, answer });
              })
              .catch(() => tapping.current.delete(answerId));
            return;
          }
          // Not stored: the choices open again.
          tapping.current.delete(answerId);
          mark(back);
        });
      return;
    }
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

  // An address that names a chat of someone else (or none): the server answers 403 or 404 for its
  // turns, and the page shows the empty chat, never an error.
  const refused = turnsQuery.error;
  useEffect(() => {
    if (refused === null || conversationId === null) return;
    const code = refused instanceof ApiFailure ? refused.status : null;
    if (code === 403 || code === 404) setConversationId(null);
  }, [refused, conversationId]);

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
    if (!isSorPage(path)) panel.open("conversation", { text: "" });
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
    asking,
    brainEmpty: live ? (liveStarters?.empty ?? false) : rec.brainEmpty,
    starters: live ? (liveStarters?.starters ?? []) : rec.starters,
    conversations,
    saved,
    conversationId,
    title: conversationId === null ? "Konuşma" : title,
    turns,
    live,
    // The turns this screen asked show whole (above); the older ones as lines, oldest first.
    lines: live
      ? (turned?.turns ?? [])
          .filter((l) => !turns.some((t) => t.answer.id === l.answer_id))
          .sort((x, y) => x.turn - y.turn)
      : [],
    older: live ? (turned?.older ?? 0) : older.length,
    busy,
    notice,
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
    // Keep and flag stay ours (C2.4): the customer's face refuses them, so their screen never sends one.
    keep: theirs ? () => {} : keep,
    flag: theirs ? () => {} : flag,
    undo: theirs ? () => {} : undo,
    copy,
    pick,
    brain,
    theirs,
    chooseBrain: (next) => {
      if (busy || next === brain || fixed !== undefined) return;
      setChosen(next);
      // Nothing of the old Brain stays: its conversations, their turns and its saved answers.
      setConversations([]);
      setByConversation({});
      setOlderBy({});
      setConversationId(null);
      setSelected(null);
      place.current = null;
    },
  };
  return <AskContext.Provider value={ask}>{children}</AskContext.Provider>;
}
