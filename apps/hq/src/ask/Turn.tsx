// One turn: the question, one status line, Bilinen, Yorum, source chips, four icon actions.
// The same block in the panel and on the Ask page (ask.md section 3). Ours, not a chat app:
// a 1 px line, no radius, no shadow, mono for labels.

import { Menu } from "@base-ui/react/menu";
import { Icon } from "../shell/icons.js";
import { usePanel } from "../shell/panel.js";
import { Tip } from "../ui/bits.js";
import { plain } from "./clean.js";
import { FLAG_WORDS, KIND_WORDS, parts, seconds, stepText, workingWord } from "./format.js";
import { type Ask, useAsk } from "./store.js";
import { type Answer, type FlagReason, NOT_KNOWN, type Turn as TurnData } from "./types.js";

const ROW = 7;

/** A numbered mark. Hover shows the source line, a click opens the proof in the panel. */
function CiteMark({ answer, n }: { answer: Answer; n: number }) {
  const panel = usePanel();
  const source = answer.sources.find((s) => s.n === n);
  return (
    <span className="group/cite inline">
      <button
        type="button"
        aria-label={`Kaynak ${n}`}
        onClick={() => panel.open("proof", { answerId: answer.id, n })}
        className="num ml-[3px] inline-block h-4 min-w-4 cursor-pointer border border-grey-2 px-[3px] align-[1.5px] leading-[14px] font-medium text-grey-6 hover:border-paper hover:bg-paper hover:text-night focus-visible:bg-paper focus-visible:text-night"
      >
        {n}
      </button>
      {source !== undefined && (
        <span
          role="tooltip"
          className="pointer-events-none absolute top-full left-0 z-20 hidden w-[min(330px,100%)] border border-paper bg-grey-1 px-3 py-2.5 text-name leading-normal text-grey-6 group-focus-within/cite:block group-hover/cite:block"
        >
          <span className="num mb-1 flex justify-between gap-2 text-grey-5">
            <span>{source.title}</span>
          </span>
          {source.quote}
        </span>
      )}
    </span>
  );
}

function Chips({ answer }: { answer: Answer }) {
  const panel = usePanel();
  const shown = answer.sources.slice(0, ROW);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((s) => (
        <button
          key={s.n}
          type="button"
          title={KIND_WORDS[s.kind]}
          onClick={() => panel.open("proof", { answerId: answer.id, n: s.n })}
          className="num inline-flex max-w-full cursor-pointer items-center gap-[7px] border border-grey-2 py-[3px] pr-[9px] pl-[3px] text-grey-6 hover:border-paper hover:text-paper"
        >
          <b className="inline-block h-4 min-w-4 flex-none bg-grey-2 text-center leading-4 font-medium text-paper">
            {s.n}
          </b>
          <span className="truncate">{s.title}</span>
        </button>
      ))}
      {answer.sources.length > ROW && (
        <button
          type="button"
          onClick={() => panel.open("details", { about: answer.id })}
          className="num inline-flex cursor-pointer items-center border border-grey-2 px-[9px] py-[3px] text-grey-6 hover:border-paper hover:text-paper"
        >
          tümü {answer.sources.length}
        </button>
      )}
    </div>
  );
}

/** The line at the right of the icons: what just happened, while it stands. */
export function metaLine(ask: Ask, answer: Answer): { text: string; undo: boolean } {
  const local = ask.local[answer.id];
  if (local?.notSaved) return { text: "Kaydedilmedi", undo: false };
  if (local?.last === "copy") return { text: "Kopyalandı", undo: false };
  const flagged = answer.flags.at(-1);
  const flagLine = flagged?.reason
    ? { text: `İşaretlendi: ${FLAG_WORDS[flagged.reason]}`, undo: true }
    : null;
  if (answer.kept !== null && !(local?.last === "flag" && flagLine)) {
    return { text: "Kaydedildi", undo: true };
  }
  return flagLine ?? { text: "", undo: false };
}

function FlagMenu({
  answer,
  open,
  setOpen,
}: {
  answer: Answer;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const ask = useAsk();
  const flagged = answer.flags.length > 0;
  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        // A flag that stands is taken back by the same touch (as the preview does).
        if (next && flagged) {
          ask.undo(answer.id);
          return;
        }
        setOpen(next);
      }}
    >
      <Menu.Trigger
        aria-label="Yanlış işaretle"
        aria-pressed={flagged}
        className={`group relative grid size-7 cursor-pointer place-items-center hover:bg-grey-2 ${flagged ? "text-yellow" : "text-grey-6 hover:text-paper"}`}
      >
        <Icon name="flag" filled={flagged} />
        <Tip name="Yanlış işaretle" keys="w" align="left" above />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={4} className="z-30">
          <Menu.Popup className="min-w-44 border border-paper bg-grey-1 outline-none">
            {(Object.keys(FLAG_WORDS) as FlagReason[]).map((reason) => (
              <Menu.Item
                key={reason}
                onClick={() => ask.flag(answer.id, reason)}
                className="block w-full cursor-pointer px-3 py-2 text-left text-[13.5px] -outline-offset-2 data-[highlighted]:bg-grey-2"
              >
                {FLAG_WORDS[reason]}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

const iconButton =
  "group relative grid size-7 cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper";

/** The four icons, and the 11 px line. They show on the selected answer and on point. */
function Actions({
  turn,
  selected,
  flagOpen,
  setFlagOpen,
}: {
  turn: TurnData;
  selected: boolean;
  flagOpen: boolean;
  setFlagOpen: (open: boolean) => void;
}) {
  const ask = useAsk();
  const panel = usePanel();
  const { answer } = turn;
  const meta = metaLine(ask, answer);
  const kept = answer.kept !== null;
  const copied = ask.local[answer.id]?.last === "copy";
  // Hidden icons take their room, so the answer does not jump when they show.
  const shown =
    selected || flagOpen
      ? ""
      : "invisible group-focus-within/turn:visible group-hover/turn:visible";
  return (
    <div className="relative -mt-1 -ml-1.5 flex items-center gap-0.5">
      <div className={`flex gap-0.5 ${shown}`}>
        {/* A question back has nothing to reuse, so it cannot be kept (C2, section 3). */}
        {answer.ask_back === null && turn.refusal !== "no_access" && (
          <button
            type="button"
            aria-label="Kaydet"
            aria-pressed={kept}
            onClick={() => ask.keep(answer.id)}
            className={`${iconButton} ${kept ? "text-yellow" : ""}`}
          >
            <Icon name="keep" filled={kept} />
            <Tip name="Kaydet" keys="k" align="left" above />
          </button>
        )}
        <button
          type="button"
          aria-label="Kopyala"
          onClick={() => ask.copy(answer.id)}
          className={iconButton}
        >
          <Icon name={copied ? "check" : "copy"} />
          <Tip name="Kopyala" keys="c" align="left" above />
        </button>
        <FlagMenu answer={answer} open={flagOpen} setOpen={setFlagOpen} />
        <button
          type="button"
          aria-label="Ayrıntılar"
          onClick={() => panel.open("details", { about: answer.id })}
          className={iconButton}
        >
          <Icon name="info" />
          <Tip name="Ayrıntılar" keys="d" align="left" above />
        </button>
      </div>
      <div aria-live="polite" className="num ml-auto min-h-4 text-[11px] text-grey-5">
        {meta.text}
        {meta.undo && (
          <>
            {" · "}
            <button
              type="button"
              onClick={() => ask.undo(answer.id)}
              className="cursor-pointer text-paper underline"
            >
              Geri al
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The Brain asks back: its question, and the choices as taps. One tap, the rest go quiet. */
function AskBack({ answer }: { answer: Answer }) {
  const ask = useAsk();
  const back = answer.ask_back;
  if (back === null) return null;
  const taken = back.picked !== null;
  return (
    <div className="grid gap-2">
      <p className="num text-grey-5">SORU</p>
      <p className="text-[15px] leading-[1.55]">{back.question}</p>
      <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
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
              className={`num flex items-center gap-[7px] border py-[3px] pr-[9px] pl-[3px] text-left ${
                chosen
                  ? "border-paper text-paper"
                  : quiet
                    ? "border-grey-2 text-grey-4"
                    : "cursor-pointer border-grey-2 text-grey-6 hover:border-paper hover:text-paper"
              }`}
            >
              <b
                className={`inline-block h-4 min-w-4 flex-none text-center leading-4 font-medium ${chosen ? "bg-paper text-night" : "bg-grey-2 text-paper"}`}
              >
                {choice.n === 0 ? "∗" : choice.n}
              </b>
              <span className="truncate">{choice.label}</span>
              {chosen && <Icon name="check" size={13} className="ml-auto" />}
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}

function Status({ turn, id }: { turn: TurnData; id: string }) {
  const ask = useAsk();
  const { answer, steps } = turn;
  if (answer.state === "working") {
    return (
      <p role="status" className="num inline-flex items-center gap-[7px] py-0.5 text-grey-6">
        <i aria-hidden="true" className="live-blink block size-[7px] bg-paper" />
        <span>{workingWord(steps)}</span>
      </p>
    );
  }
  const open = ask.openSteps.has(answer.id);
  const total = answer.ms_total === null ? "" : ` · ${seconds(answer.ms_total)} sn`;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => ask.toggleSteps(answer.id)}
        className="num inline-flex cursor-pointer items-center gap-[7px] self-start py-0.5 text-grey-6 hover:text-paper"
      >
        {answer.found ? (
          <>
            <Icon name="check" size={13} />
            <span>
              Kontrol edildi · {answer.sources.length} kaynak{total}
            </span>
          </>
        ) : (
          // Nothing was found, so nothing was checked: no check mark and no "checked" (call).
          <span>Bulunamadı{total}</span>
        )}
        <Icon
          name="chevron"
          size={13}
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div
          id={id}
          className="num -mt-1 border-l border-grey-2 py-0.5 pl-3 leading-[1.75] text-grey-6"
        >
          {steps.map((step) => (
            <div key={step.n}>
              <span className="inline-block w-[52px] tabular-nums text-grey-5">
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

export function Turn({
  turn,
  flagOpen,
  setFlagOpen,
}: {
  turn: TurnData;
  /** The flag menu of this answer is open (`w` opens it; the Conversation holds which). */
  flagOpen: boolean;
  setFlagOpen: (open: boolean) => void;
}) {
  const ask = useAsk();
  const { answer } = turn;
  const selected = ask.selected === answer.id;
  const p = parts(answer);
  const ready = answer.state === "ready";
  const failed = answer.state === "failed" || answer.state === "stopped";
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the arrows move the selection, a click only adds to it
    // biome-ignore lint/a11y/noStaticElementInteractions: same
    <div
      data-turn={answer.id}
      data-selected={selected}
      onClick={() => ask.select(answer.id)}
      className="group/turn flex flex-col gap-3"
    >
      <div className="max-w-[88%] self-end bg-grey-2 px-3 py-2 text-[14.5px] leading-[1.45] break-words">
        {answer.question}
      </div>
      {turn.unsaved === "question" && (
        <p role="status" className="num -mt-1.5 self-end text-grey-5">
          Kaydedilmedi
        </p>
      )}
      {answer.ask_back !== null ? (
        <AskBack answer={answer} />
      ) : turn.waitEnded === true && answer.state === "working" ? (
        // The wait for this answer ran out: nothing runs the loop on a timer, so it may never come.
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-[15px] leading-[1.55]">
            Cevap gelmedi.
          </p>
          <button
            type="button"
            onClick={() => ask.retry(answer.id)}
            className="num cursor-pointer border border-grey-2 px-2.5 py-1.5 text-paper hover:bg-grey-2"
          >
            Tekrar dene
          </button>
        </div>
      ) : failed ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-[15px] leading-[1.55]">
            Cevap yazılamadı.
          </p>
          <button
            type="button"
            onClick={() => ask.retry(answer.id)}
            className="num cursor-pointer border border-grey-2 px-2.5 py-1.5 text-paper hover:bg-grey-2"
          >
            Yeniden dene
          </button>
        </div>
      ) : (
        <>
          {turn.refusal !== "no_access" && <Status turn={turn} id={`steps-${answer.id}`} />}
          {turn.refusal === "no_access" && ready && (
            // Nothing was checked: a locked outline and the sentence (frame section 5, line 8).
            <p
              data-locked=""
              className="border border-grey-3 px-3 py-2.5 text-[15px] leading-[1.55] text-grey-6"
            >
              Bu bilgi kapalı bir alanda. Erişim isteyin.
            </p>
          )}
          {turn.refusal !== "no_access" && ready && (
            <div>
              <span className="sr-only">Bilinen</span>
              {p.notKnown ? (
                <>
                  <p className="mb-2 text-[15px] leading-[1.55]">{NOT_KNOWN}</p>
                  <p className="num text-grey-5">Eksik olarak kaydedildi</p>
                </>
              ) : (
                p.bilinen.map((k) => (
                  <p key={k.n} className="relative mb-2 text-[15px] leading-[1.55]">
                    {k.sentence}
                    {k.sources.map((n) => (
                      <CiteMark key={n} answer={answer} n={n} />
                    ))}
                  </p>
                ))
              )}
              {(p.yorum.length > 0 || answer.unchecked.length > 0) && (
                <div className="mt-1 border-l-2 border-grey-2 py-px pl-3 text-sm leading-normal text-grey-6">
                  <b className="num mb-px block text-[10.5px] tracking-[0.09em] font-medium text-grey-5">
                    YORUM
                  </b>
                  {p.yorum.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  {answer.unchecked.map((line) => (
                    <p key={line}>
                      {plain(line)} <span className="num text-grey-5">kontrol edilmedi</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
          {ready && turn.refusal !== "no_access" && !p.notKnown && <Chips answer={answer} />}
        </>
      )}
      {ready && (
        <Actions turn={turn} selected={selected} flagOpen={flagOpen} setFlagOpen={setFlagOpen} />
      )}
    </div>
  );
}
