// The new Bugün (F10, screen book sitting 2, part C, ruled 14 Dec 2026): one queue in four steps of urgency, and the
// fixed answers of every kind of item. Pure: no React, so the page, the decision window and the tests read one rule.
//
//   1 İŞ DURDU        a job stands still until the person answers: a cap reached, an agent's question, a danger act
//   2 ONAY BEKLİYOR   something is ready and leaves the house, or is written, on a yes: a report, an output, a change
//   3 BEYİN SORUYOR   the Brain's own knowledge needs a decision: a clash, a match, a spot check, a fact on people or money
//   4 BİLGİNİZE       notices: the month's allowance, a deletion day. Seeing is enough.
//
// Steps 1 and 2 are decided one by one (money, and what leaves the house); steps 3 and 4 take ticks and bulk answers.

import type { QueueLine } from "../waiting/types.js";
import { MATCH_WORD, parts } from "../waiting/words.js";

export type Step = "stop" | "approve" | "ask" | "note";
export const STEPS: readonly Step[] = ["stop", "approve", "ask", "note"];

export const STEP_NAME: Record<Step, string> = {
  stop: "İş durdu",
  approve: "Onay bekliyor",
  ask: "Beyin soruyor",
  note: "Bilginize",
};

/** The "?" tip of each step: its one sentence. */
export const STEP_TIP: Record<Step, string> = {
  stop: "Bir iş siz yanıt verene kadar duruyor.",
  approve: "Bir şey hazır; onayınızla dışarı çıkar ya da yazılır.",
  ask: "Beynin kendi bilgisi bir karar istiyor.",
  note: "Bilmeniz yeter; görmeniz yeterli.",
};

/** How many cards a step shows before "N daha" (step 3: six). */
export const SHOWN: Record<Step, number> = { stop: 4, approve: 4, ask: 6, note: 4 };

/** Whose approval leaves the house or writes a paper: a report, an output, a change, a worker's card, a Brain's type. */
const OUTWARD = new Set(["report", "output", "change_set", "worker_card", "brain_type", "task"]);

export function stepOf(line: QueueLine): Step {
  switch (line.kind) {
    case "spend":
    case "question":
    case "danger":
      return "stop";
    case "allowance":
    case "danger_day":
      return "note";
    case "approve":
      return line.points_at && OUTWARD.has(line.points_at.type) ? "approve" : "ask";
    default:
      return "ask";
  }
}

/** True on steps whose cards may be ticked and answered together. */
export const bulkStep = (step: Step): boolean => step === "ask" || step === "note";

/** A waiting fact: an approve item on a claim (its "no" needs a reason). */
export const isFact = (line: QueueLine): boolean =>
  line.kind === "approve" && line.points_at?.type === "claim";

/**
 * One answer of a card. `decide` is the body of the decide call; `group` the decision of a whole clash group;
 * `danger` a danger request's step; `open` an answer that decides nothing (Karşılaştır: it opens the comparison).
 * `reason`: a "no" that asks one of the five reasons first. `main`: the paper button. `risk`: a risk button, far
 * from the others and never pressed by a key. `bulk`: it may be given to several ticked cards at once.
 */
export type Answer = {
  key: string;
  word: string;
  main?: boolean;
  risk?: boolean;
  reason?: boolean;
  bulk?: boolean;
  /** Only in the decision window, never on the card. */
  windowOnly?: boolean;
  /** It asks one day first (İkisi de doğru: "Yenisi hangi tarihten beri doğru?"), sent as `true_from` (F11.2). */
  date?: boolean;
  act:
    | {
        type: "decide";
        body: { decision: string; choice?: string; cap_usd?: number; true_from?: string };
      }
    | {
        type: "group";
        decision: "keep_old" | "take_new" | "both_true";
        /**
         * The rows set by hand in the decision window (Eski / Yeni), by item id. A row set the other way from
         * `decision` is left out of the group's decision (`except`) and decided by itself.
         */
        rows?: Readonly<Record<string, "keep_old" | "take_new">>;
      }
    | { type: "danger"; step: "confirm" | "cancel" }
    | { type: "open" }
    /** Line E4, "Hepsini onayla": every open question of these files, decided as each one's own "approve" does. */
    | { type: "file"; record_ids: string[] }
    /** Line E4, "N kararı kaydet": the choices made in the file window, each a decide call on its item. */
    | { type: "items"; decisions: { id: string; body: { decision: string; reason?: string } }[] }
    /** F11.8: an answer that decides nothing and goes to a page (Taslağı aç: the draft's report; Düzelt: the team). */
    | { type: "go"; to: string };
};

/** The cap a "3 $ ekle" raises to: three dollars over the cap that stopped the work. */
export const RAISE_BY = 3;

export type Who = {
  /** This person may raise a cap (a role that sees money). */
  mayRaise: boolean;
  /** This person asked for the danger act themselves: it waits for another founder. */
  askedByMe: boolean;
  /** A clash group of more than one clash: decided once. */
  group: boolean;
};

const decide = (decision: string, extra: { choice?: string; cap_usd?: number } = {}) => ({
  type: "decide" as const,
  body: { decision, ...extra },
});

/** The fixed answers of a kind, in their order; the first main one is the paper button. */
export function answersOf(line: QueueLine, who: Who): Answer[] {
  switch (line.kind) {
    case "file":
      return [
        { key: "open", word: "Sorulara bak", main: true, act: { type: "open" } },
        {
          key: "all",
          word: "Hepsini onayla",
          act: { type: "file", record_ids: line.file ? [line.file.record_id] : [] },
        },
      ];
    case "upload":
      return [{ key: "open", word: "Sorulara bak", main: true, act: { type: "open" } }];
    case "spend": {
      const cap = line.cap;
      const end: Answer = {
        key: "dismiss",
        word: cap?.cap === "round" ? "Bitir, raporu yaz" : "Bitir",
        main: true,
        act: decide("dismiss"),
      };
      const can = who.mayRaise && cap?.raisable === true && cap.cap_usd != null;
      if (!can) return [end];
      return [
        end,
        {
          key: "raise",
          word: `${RAISE_BY} $ ekle`,
          act: decide("approve", {
            cap_usd: Math.round(((cap?.cap_usd ?? 0) + RAISE_BY) * 100) / 100,
          }),
        },
      ];
    }
    case "question": {
      const q = line.question;
      if (!q) return [];
      // The agent's pick first, as the main one; the other choices after it in their own order.
      const pick = q.choices.find((c) => c.key === q.pick);
      const rest = q.choices.filter((c) => c.key !== q.pick);
      return [...(pick ? [pick] : []), ...rest].map((c) => ({
        key: `choose:${c.key}`,
        word: c.label,
        main: c.key === q.pick,
        act: decide("choose", { choice: c.key }),
      }));
    }
    case "danger":
      return [
        {
          key: "cancel",
          word: who.askedByMe ? "Vazgeç" : "Reddet",
          main: true,
          act: { type: "danger", step: "cancel" },
        },
        ...(who.askedByMe
          ? []
          : [
              {
                key: "confirm",
                word: "Onayla",
                risk: true,
                windowOnly: true,
                act: { type: "danger", step: "confirm" },
              } satisfies Answer,
            ]),
      ];
    case "clash":
      if (who.group)
        return [
          { key: "open", word: "Karşılaştır", main: true, act: { type: "open" } },
          {
            key: "take_new",
            word: "Yenisi geçsin",
            bulk: true,
            act: { type: "group", decision: "take_new" },
          },
          {
            key: "keep_old",
            word: "Eskisi kalsın",
            bulk: true,
            act: { type: "group", decision: "keep_old" },
          },
        ];
      // A clash is never decided blind: with no fact to point at it only opens.
      if (line.points_at?.type !== "claim" || !line.brain)
        return [{ key: "open", word: "Karşılaştır", main: true, act: { type: "open" } }];
      return [
        { key: "open", word: "Karşılaştır", main: true, act: { type: "open" } },
        { key: "take_new", word: "Yenisi geçsin", bulk: true, act: decide("take_new") },
        { key: "keep_old", word: "Eskisi kalsın", bulk: true, act: decide("keep_old") },
        {
          key: "both_true",
          word: "İkisi de doğru",
          windowOnly: true,
          date: true,
          act: decide("both_true"),
        },
      ];
    case "match": {
      const m = parts(line).match;
      const w = MATCH_WORD(m?.noun ?? "");
      return [
        { key: "approve", word: w.approve, main: true, bulk: true, act: decide("approve") },
        { key: "dismiss", word: w.dismiss, bulk: true, act: decide("dismiss") },
      ];
    }
    case "score":
      return [
        { key: "right", word: "Doğru", main: true, bulk: true, act: decide("right") },
        { key: "wrong", word: "Yanlış", reason: true, act: decide("wrong") },
      ];
    case "allowance":
    case "danger_day":
      return [{ key: "dismiss", word: "Gördüm", main: true, bulk: true, act: decide("dismiss") }];
    default: {
      // F11.3: a draft Brain's approval opens its draft; a team's output is fixed in its place, and refused only in
      // the window. Neither is answered in bulk: both leave the house.
      const slug = line.brain?.slug;
      if (line.approval === "draft_brain") {
        // The draft is the room edition the item names: its own report page (Tam sayfa).
        const report = line.points_at?.type === "report" && slug ? line.points_at.id : null;
        return [
          { key: "approve", word: "Onayla", main: true, act: decide("approve") },
          {
            key: "draft",
            word: "Taslağı aç",
            act: report
              ? { type: "go", to: `/brains/${slug}/reports/${report}` }
              : { type: "open" },
          },
        ];
      }
      if (line.approval === "team_output")
        return [
          { key: "approve", word: "Onayla", main: true, act: decide("approve") },
          {
            key: "fix",
            word: "Düzelt",
            act:
              line.team && slug
                ? { type: "go", to: `/brains/${slug}/teams/${line.team.key}` }
                : { type: "open" },
          },
          { key: "dismiss", word: "Reddet", windowOnly: true, act: decide("dismiss") },
        ];
      // Every approval: Onayla, then Reddet. A "no" on a fact asks for its reason first.
      const fact = isFact(line);
      const outward = stepOf(line) === "approve";
      return [
        { key: "approve", word: "Onayla", main: true, bulk: !outward, act: decide("approve") },
        {
          key: "dismiss",
          word: "Reddet",
          reason: fact,
          bulk: !outward && !fact,
          act: decide("dismiss"),
        },
      ];
    }
  }
}

/** The answers the ticked cards share, by word, each with how many of them take it. Risk and reasoned answers are never shared. */
export function sharedAnswers(sets: Answer[][]): { word: string; count: number }[] {
  if (sets.length === 0) return [];
  const words = (s: Answer[]) => s.filter((a) => a.bulk && !a.risk && !a.reason).map((a) => a.word);
  const first = words(sets[0] ?? []);
  return first
    .filter((w) => sets.every((s) => words(s).includes(w)))
    .map((word) => ({ word, count: sets.length }));
}
