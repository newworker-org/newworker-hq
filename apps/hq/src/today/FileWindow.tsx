// Line E4 (sheet 09): the decision window of a file card. It shows only the questions, one under another. Each has its
// reason as a caps label; the new sentence and, where there is one, the old sentence with its file and page; a switch
// Eski | Yeni with the agent's pick marked "Öneri", or, for a doubt of the Checker, its one-line note and Doğru | Yanlış.
// One button at the foot ("3 kararı kaydet") sends the choices made; a question left alone stays open.

import type { fileAskItem } from "@hq/contracts";
import type { z } from "zod";
import { BareButton } from "../ui/parts/Bare.js";
import type { Answer } from "./steps.js";
import { T } from "./words.js";

type Item = z.infer<typeof fileAskItem>;
export type Choice = "old" | "new" | "right" | "wrong";
export type Picks = ReadonlyMap<string, Choice>;

export const F = {
  reason: {
    clash: "Çelişki",
    touches_confirmed: "Onaylı bilgiyi değiştiriyor",
    low_confidence: "Denetçi emin değil",
    spot_check: "Kontrol örneği",
  },
  oldName: "Eski",
  newName: "Yeni",
  right: "Doğru",
  wrong: "Yanlış",
  pick: "Öneri",
  loading: "Sorular okunuyor.",
  none: "Bu dosyada soru kalmadı.",
  was: "Eski bilgi",
  now: "Yeni bilgi",
  page: (p: number) => `s. ${p}`,
} as const;

/** A switch of two: the first is Eski or Doğru, the second Yeni or Yanlış. */
const sides = (item: Item): [Choice, Choice] =>
  item.reason === "clash" || item.reason === "touches_confirmed"
    ? ["old", "new"]
    : ["right", "wrong"];
const WORD: Record<Choice, string> = {
  old: F.oldName,
  new: F.newName,
  right: F.right,
  wrong: F.wrong,
};

/** What a choice does to its item: the decide call's body, the same words the cards use. */
export function bodyOf(item: Item, choice: Choice): { decision: string; reason?: string } {
  if (item.kind === "score")
    return choice === "right" ? { decision: "right" } : { decision: "wrong", reason: "misread" };
  if (item.kind === "clash") return { decision: choice === "old" ? "keep_old" : "take_new" };
  // A waiting fact: Yeni and Doğru let it in; Eski and Yanlış turn it down, and a "no" says why.
  return choice === "new" || choice === "right"
    ? { decision: "approve" }
    : { decision: "dismiss", reason: choice === "old" ? "outdated" : "misread" };
}

/** The save answer for the choices made so far: its word counts them. Null when none is made. */
export function saveAnswer(items: readonly Item[], picks: Picks): Answer | null {
  const decisions = items.flatMap((i) => {
    const c = picks.get(i.id);
    return c ? [{ id: i.id, body: bodyOf(i, c) }] : [];
  });
  if (decisions.length === 0) return null;
  return {
    key: "save",
    word: T.decidedFile(decisions.length),
    main: true,
    act: { type: "items", decisions },
  };
}

export function FileBody({
  items,
  picks,
  onPick,
  state,
}: {
  items: readonly Item[] | undefined;
  picks: Picks;
  onPick: (id: string, c: Choice) => void;
  state: "loading" | "ready" | "failed";
}) {
  if (state === "loading") return <p className="text-grey-6">{F.loading}</p>;
  if (!items || items.length === 0) return <p className="text-grey-6">{F.none}</p>;
  return (
    <ul aria-label="Sorular" className="grid gap-0">
      {items.map((item) => {
        const [a, b] = sides(item);
        const chosen = picks.get(item.id);
        const choice = (c: Choice) => (
          <BareButton
            key={c}
            pressed={chosen === c}
            onPress={() => onPick(item.id, c)}
            data={["choice", `${item.id}:${c}`]}
            className={`flex h-8 cursor-pointer items-center gap-2 border px-3 text-name ${chosen === c ? "border-paper text-paper" : "border-grey-3 text-grey-6 hover:bg-grey-2"}`}
          >
            {WORD[c]}
            {item.pick === c && <span className="lbl text-paper">{F.pick}</span>}
          </BareButton>
        );
        return (
          <li
            key={item.id}
            data-question={item.id}
            className="grid gap-3 border-t border-grey-2 py-4"
          >
            <span className="lbl text-paper">{F.reason[item.reason]}</span>
            <div className="grid gap-1">
              <span className="lbl text-grey-5">{F.now}</span>
              <p className="text-lead leading-6">{item.new}</p>
            </div>
            {item.old && (
              <div className="grid gap-1">
                <span className="lbl text-grey-5">{F.was}</span>
                <p className="text-body text-grey-7">{item.old.sentence}</p>
                {(item.old.file || item.old.page != null) && (
                  <p className="text-name text-grey-5">
                    {[item.old.file, item.old.page != null ? F.page(item.old.page) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
            )}
            {item.note && <p className="text-name text-grey-6">{item.note}</p>}
            <fieldset className="m-0 flex gap-2 border-0 p-0">
              <legend className="sr-only">{F.reason[item.reason]}</legend>
              {choice(a)}
              {choice(b)}
            </fieldset>
          </li>
        );
      })}
    </ul>
  );
}
