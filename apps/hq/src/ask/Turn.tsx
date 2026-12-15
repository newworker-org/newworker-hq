// One turn as in the approved preview (ask-look-2): the question on grey-1, the answer in Archivo
// with a dot per source in its document's colour, margin notes, "N kaynak, M belge", the actions.
// The same block in the panel and on the Ask page. The working line (Status while working) is
// another builder's.

import { useEffect, useState } from "react";
import { Icon } from "../shell/icons.js";
import { usePanel } from "../shell/panel.js";
import { AnswerText } from "./answer/Answer.js";
import { Actions, Sheet, Sources } from "./answer/Under.js";
import { plain } from "./clean.js";
import { FLAG_WORDS, parts, seconds, stepText } from "./format.js";
import { type Ask, LOST, useAsk } from "./store.js";
import { type Answer, NOT_KNOWN, type Turn as TurnData } from "./types.js";
import { foldLine, Working } from "./Working.js";

/** A phone (≤ 640 px) opens the paper as a bottom sheet. */
function usePhone(): boolean {
  const query = "(max-width: 640px)";
  const [phone, setPhone] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.(query).matches === true,
  );
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const on = () => setPhone(list.matches);
    list.addEventListener("change", on);
    return () => list.removeEventListener("change", on);
  }, []);
  return phone;
}

/** The line beside the actions: what just happened, while it stands. */
export function metaLine(ask: Ask, answer: Answer): { text: string; undo: boolean } {
  const local = ask.local[answer.id];
  if (local?.notSaved) return { text: "Kaydedilmedi", undo: false };
  if (local?.last === "copy") return { text: "Kopyalandı", undo: false };
  const flagged = answer.flags.at(-1);
  const flagLine = flagged?.reason
    ? { text: `İşaretlendi: ${FLAG_WORDS[flagged.reason]}`, undo: true }
    : null;
  if (answer.kept !== null && !(local?.last === "flag" && flagLine)) {
    return { text: "Saklandı", undo: true };
  }
  return flagLine ?? { text: "", undo: false };
}

/** The Brain asks back: its question, and the choices as taps. One tap, the rest go quiet. */
function AskBack({ answer }: { answer: Answer }) {
  const ask = useAsk();
  const back = answer.ask_back;
  if (back === null) return null;
  const taken = back.picked !== null;
  return (
    <div className="grid max-w-[640px] gap-3.5 bg-grey-1 px-5 py-[18px]">
      <p className="text-head leading-[1.6] text-paper">{back.question}</p>
      {ask.theirs ? (
        // A pick is ours to send (POST pick stays ours, C2.4): a customer gets the question and how to go on.
        <p className="text-name text-grey-6">{THEIR_ASK_BACK}</p>
      ) : (
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
          <legend className="sr-only">{back.question}</legend>
          {back.choices.map((choice) => {
            const chosen = back.picked === choice.n;
            const quiet = taken && !chosen;
            return (
              <button
                key={choice.n}
                type="button"
                aria-pressed={chosen}
                aria-disabled={!back.open || undefined}
                onClick={() => ask.pick(answer.id, choice.n)}
                className={`inline-flex max-w-full items-center gap-2 px-3.5 py-2 text-left text-name ${
                  chosen
                    ? "bg-paper font-medium text-night"
                    : quiet
                      ? "bg-grey-1 text-grey-5"
                      : "cursor-pointer bg-grey-2 text-paper hover:bg-grey-3"
                }`}
              >
                <span className="truncate">{choice.label}</span>
                {chosen && <Icon name="check" size={13} />}
              </button>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

/** Under a question back, for a customer: they cannot pick, so they ask again with more. */
export const THEIR_ASK_BACK = "Sorunuzu biraz daha açık yazıp yeniden sorabilirsiniz.";

/** Said in the answer face when no sentence of the answer was checked against a source. */
export const NO_CHECKED = "Kaynaklarla doğrulanmış bir cümle yok.";

/** What Yorum shows, in order: the cleaned lines, then the unchecked ones with their word. */
function yorumOf(answer: Answer, yorum: readonly string[]) {
  return [
    ...yorum.map((text) => ({ text, unchecked: false })),
    ...answer.unchecked.map((line) => ({ text: plain(line), unchecked: true })),
  ];
}

/**
 * Yorum, folded under the checked answer: one quiet line "Yorum · N satır" opens the lines in
 * place and closes them again. With no checked sentence it stands open, marked "Doğrulanmadı".
 */
function Yorum({
  id,
  lines,
  checked,
}: {
  id: string;
  lines: { text: string; unchecked: boolean }[];
  checked: boolean;
}) {
  const [open, setOpen] = useState(!checked);
  if (lines.length === 0) return null;
  return (
    <div className="mt-3.5 grid justify-items-start gap-1 text-name leading-[1.55] text-grey-6">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((was) => !was);
        }}
        className="inline-flex cursor-pointer items-center gap-2 py-0.5 text-name text-grey-5 hover:text-paper"
      >
        <span>
          Yorum · {lines.length} satır{checked ? "" : " · Doğrulanmadı"}
        </span>
        <Icon
          name="chevron"
          size={12}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div id={id} className="grid gap-1">
          {lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two lines may read the same; the order is fixed
            <p key={i}>
              {line.text}
              {line.unchecked && <span className="text-grey-5"> kontrol edilmedi</span>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Status({ turn, id }: { turn: TurnData; id: string }) {
  const ask = useAsk();
  const { answer, steps } = turn;
  if (answer.state === "working") {
    return <Working steps={steps} />;
  }
  const open = ask.openSteps.has(answer.id);
  const total = answer.ms_total === null ? "" : seconds(answer.ms_total);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => ask.toggleSteps(answer.id)}
        className="inline-flex cursor-pointer items-center gap-2.5 self-start py-1 text-name text-grey-6 tabular-nums hover:text-paper"
      >
        {/* The sign folds to one line. Only the steps that really ran are counted; no yellow. */}
        {/* A customer's Ayrıntılar shows only their own steps, so their line names no count (C2.4 pictures). */}
        <span>{foldLine(answer, ask.theirs ? [] : steps, total)}</span>
        <Icon
          name="chevron"
          size={13}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div id={id} className="mt-1.5 grid gap-1 pl-0.5 text-name leading-[1.5] text-grey-6">
          {steps.map((step) => (
            <div key={step.n}>
              <span className="inline-block w-[64px] tabular-nums text-grey-5">
                {step.ms === null ? "" : `${seconds(step.ms)} sn`}
              </span>
              {stepText(step)}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** The chat page's sentence when the answer knows nothing (sheet 02); the panel and the window keep NOT_KNOWN. */
export const NO_ANSWER = "Bilmiyorum. Bu Beynin kayıtlarında yok.";

export function Turn({
  turn,
  chat = false,
  flagOpen,
  setFlagOpen,
  onOpen,
}: {
  turn: TurnData;
  /** On the chat page: the question stands as a list row's block, and "knows nothing" has its own sentence. */
  chat?: boolean;
  /** The "…" menu of this answer is open (`w` opens it; the Conversation holds which). */
  flagOpen: boolean;
  setFlagOpen: (open: boolean) => void;
  /** Where a source opens when the paper is not the side panel's (the Sor window draws its own). */
  onOpen?: (n: number) => void;
}) {
  const ask = useAsk();
  const panel = usePanel();
  const phone = usePhone();
  const [sheet, setSheet] = useState<number | null>(null);
  const { answer } = turn;
  const selected = ask.selected === answer.id;
  const p = parts(answer);
  const ready = answer.state === "ready";
  const failed = answer.state === "failed" || answer.state === "stopped";
  const meta = metaLine(ask, answer);

  // The paper: beside, in the side panel; on a phone, a bottom sheet. Esc closes the sheet.
  const openPaper = (n: number) => {
    ask.select(answer.id);
    if (onOpen) onOpen(n);
    else if (phone) setSheet(n);
    else panel.open("proof", { answerId: answer.id, n });
  };
  useEffect(() => {
    if (sheet === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setSheet(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [sheet]);

  const answered = ready && turn.refusal !== "no_access" && answer.ask_back === null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the arrows move the selection, a click only adds to it
    // biome-ignore lint/a11y/noStaticElementInteractions: same
    <div
      data-turn={answer.id}
      data-selected={selected}
      onClick={() => ask.select(answer.id)}
      className="group/turn flex flex-col"
    >
      {/* His own question on the right of the column, the Brain's answer on the left. */}
      <div
        data-question=""
        className={`mb-6 w-fit max-w-[80%] self-end bg-grey-1 text-name leading-[1.5] break-words text-paper ${chat ? "px-3 py-2" : "px-4 py-2.5"}`}
      >
        {answer.question}
      </div>
      {turn.unsaved === "question" && (
        <p role="status" className="-mt-4 mb-4 self-end text-name text-grey-5">
          Kaydedilmedi
        </p>
      )}
      {answer.ask_back !== null ? (
        <AskBack answer={answer} />
      ) : turn.waitEnded === true && answer.state === "working" ? (
        // The wait for this answer ran out: nothing runs the loop on a timer, so it may never come.
        <div className="grid justify-items-start gap-3">
          <p role="alert" className="text-head leading-[1.62]">
            {turn.lost === undefined ? "Cevap gelmedi." : LOST[turn.lost]}
          </p>
          {turn.lost === undefined && (
            <button
              type="button"
              onClick={() => ask.retry(answer.id)}
              className="cursor-pointer bg-grey-2 px-3.5 py-2 text-name text-paper hover:bg-grey-3"
            >
              Tekrar dene
            </button>
          )}
        </div>
      ) : failed ? (
        <div className="grid justify-items-start gap-3">
          <p role="alert" className="text-head leading-[1.62]">
            Cevap yazılamadı.
          </p>
          <button
            type="button"
            onClick={() => ask.retry(answer.id)}
            className="cursor-pointer bg-grey-2 px-3.5 py-2 text-name text-paper hover:bg-grey-3"
          >
            Yeniden dene
          </button>
        </div>
      ) : (
        <>
          {turn.refusal !== "no_access" && (
            <div className="mb-[18px] flex flex-col">
              <Status turn={turn} id={`steps-${answer.id}`} />
            </div>
          )}
          {turn.refusal === "no_access" && ready && (
            // Nothing was checked: a locked outline and the sentence (frame section 5, line 8).
            <p
              data-locked=""
              className="max-w-[62ch] border border-grey-3 px-4 py-3 text-head leading-[1.62] text-grey-6"
            >
              Bu bilgi kapalı bir alanda. Erişim isteyin.
            </p>
          )}
          {answered &&
            (p.notKnown ? (
              // Scene "Henüz yok": the sentence in the answer face, the gap line under it.
              <div className="max-w-[62ch]">
                <span className="sr-only">Bilinen</span>
                <p className="text-head leading-[1.62] text-paper">
                  {chat ? NO_ANSWER : NOT_KNOWN}
                </p>
                <p className="mt-3.5 text-name text-grey-6">Eksik olarak kaydedildi</p>
              </div>
            ) : (
              <AnswerText answer={answer} claims={p.bilinen} open={openPaper}>
                {p.bilinen.length === 0 && (
                  // Nothing checked: the screen says so plainly, and Yorum stands open, marked.
                  <p data-none-checked="">{NO_CHECKED}</p>
                )}
                <Yorum
                  id={`yorum-${answer.id}`}
                  lines={yorumOf(answer, p.yorum)}
                  checked={p.bilinen.length > 0}
                />
              </AnswerText>
            ))}
        </>
      )}
      {ready && (
        <div className="mt-[22px] flex flex-wrap items-center gap-x-[18px] gap-y-1.5">
          {answered && !p.notKnown && <Sources answer={answer} open={openPaper} />}
          <Actions turn={turn} moreOpen={flagOpen} setMoreOpen={setFlagOpen} />
          <div aria-live="polite" className="min-h-4 w-full text-num text-grey-5">
            {meta.text}
            {meta.undo && (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    ask.undo(answer.id);
                  }}
                  className="cursor-pointer text-paper underline"
                >
                  Geri al
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {sheet !== null && <Sheet answer={answer} n={sheet} close={() => setSheet(null)} />}
    </div>
  );
}
