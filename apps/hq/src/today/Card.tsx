// The three sizes of a waiting entry on Bugün (sitting 2, C1): a full card (İş durdu, Onay bekliyor), a short card
// (Beyin soruyor) and a line (Bilginize). Each holds who, why, one sentence, at most two values and its fixed answers.
// The rest opens in the middle (onOpen). Once answered it folds to a line with "Geri al" while its hold runs out.

import { REJECT_REASONS, type RejectReason } from "@hq/contracts";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BareButton } from "../ui/parts/Bare.js";
import { Button } from "../ui/parts/Button.js";
import { type Colour, LINE_BG } from "../ui/parts/Swatch.js";
import { cancelHold, type Hold, useHold } from "../waiting/hold.js";
import { age, REASON_WORD, refusal } from "../waiting/words.js";
import { keyOf } from "./decide.js";
import type { Entry } from "./read.js";
import type { Answer } from "./steps.js";
import { areaOf, kindWord, sentenceOf, T, valuesOf } from "./words.js";

export type CardProps = {
  entry: Entry;
  answers: Answer[];
  colour: Colour | "own";
  askedByMe: boolean;
  /** Answer it: the hold starts (a reason with a "no" that asks one). */
  onAnswer: (a: Answer, reason?: RejectReason) => void;
  /** Open it in the middle (Ayrıntı, the sentence, Karşılaştır). */
  onOpen: () => void;
  /** Steps 3 and 4: the tick square. */
  tick?: { on: boolean; shown: boolean; onTick: (range: boolean) => void };
  /** A held bulk answer stands for this entry elsewhere: draw nothing here. */
  hidden?: boolean;
};

/** The Brain's colour square and name. */
export function BrainTag({ entry, colour }: { entry: Entry; colour: Colour | "own" }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <i
        aria-hidden="true"
        className={`block size-2.5 flex-none ${colour === "own" ? "bg-paper" : LINE_BG[colour]}`}
      />
      <span className="min-w-0 truncate text-name text-grey-6">
        {entry.line.brain?.name ?? "HQ"}
      </span>
    </span>
  );
}

/** The top line: the kind's word in yellow capitals, the Brain, its area, the group chip, and how long it waited. */
function Top({
  entry,
  colour,
  tick,
  chip,
}: Pick<CardProps, "entry" | "colour" | "tick"> & { chip?: string }) {
  const area = areaOf(entry.line);
  return (
    <div className="flex min-w-0 items-center gap-3">
      {tick && <Tick {...tick} />}
      <span className="lbl flex-none text-yellow">{kindWord(entry.line)}</span>
      <BrainTag entry={entry} colour={colour} />
      {area && <span className="min-w-0 truncate text-name text-grey-5">· {area}</span>}
      {chip && (
        <span className="lbl-plain flex-none border border-grey-3 px-1.5 text-grey-6">{chip}</span>
      )}
      {entry.group && (
        <span className="lbl-plain flex-none border border-grey-3 px-1.5 text-grey-6">
          {T.clashes(entry.group.n)}
        </span>
      )}
      <span className="num ml-auto flex-none text-grey-5">{age(entry.line.created_at)}</span>
    </div>
  );
}

/** The tick square (16): drawn on hover, and on every card once one is ticked. Shift and a press ticks a range. */
export function Tick({ on, shown, onTick }: NonNullable<CardProps["tick"]>) {
  // The part's press gives no event: the Shift of the same click is read on its way down.
  const shift = useRef(false);
  return (
    <span
      className={`flex-none ${shown || on ? "" : "invisible group-hover:visible focus-within:visible"}`}
      onClickCapture={(e) => {
        shift.current = e.shiftKey;
      }}
    >
      <BareButton
        pressed={on}
        label={T.pick}
        title={T.pick}
        data={["tick", ""]}
        onPress={() => onTick(shift.current)}
        className={`grid size-4 cursor-pointer place-items-center border ${on ? "border-paper bg-paper" : "border-grey-4"}`}
      >
        {on && <i aria-hidden="true" className="block size-2 bg-night" />}
      </BareButton>
    </span>
  );
}

/** The answers: the main one paper, the others outlined; a "no" with a reason opens the five reasons under it. */
export function Answers({
  answers,
  onAnswer,
  pick,
  size = "M",
}: {
  answers: Answer[];
  onAnswer: CardProps["onAnswer"];
  /** The agent's pick, named after the buttons. */
  pick?: string;
  size?: "S" | "M";
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const shown = answers.filter((a) => !a.windowOnly).slice(0, 3);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {shown.map((a) => (
        <span key={a.key} className="relative">
          <Button
            kind={a.main ? "main" : "quiet"}
            size={size}
            label={a.word}
            expanded={a.reason ? asking === a.key : undefined}
            onPress={() => (a.reason ? setAsking(asking === a.key ? null : a.key) : onAnswer(a))}
          />
          {a.reason && asking === a.key && (
            <Reasons
              onPick={(r) => {
                setAsking(null);
                onAnswer(a, r);
              }}
              onClose={() => setAsking(null)}
            />
          )}
        </span>
      ))}
      {pick && <span className="text-name text-grey-5">{T.agentPick(pick)}</span>}
    </div>
  );
}

/** The five fixed reasons, as a small list under the button. Esc closes it. */
function Reasons({ onPick, onClose }: { onPick: (r: RejectReason) => void; onClose: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => list.current?.querySelector<HTMLElement>("button")?.focus(), []);
  return (
    <ul
      ref={list}
      aria-label={T.why}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className="absolute top-full left-0 z-10 mt-1 grid w-48 border border-grey-3 bg-grey-1 py-1"
    >
      {REJECT_REASONS.map((r) => (
        <li key={r}>
          <BareButton
            onPress={() => onPick(r)}
            data={["reason", r]}
            className="h-8 w-full cursor-pointer px-3 text-left text-name hover:bg-grey-2"
          >
            {REASON_WORD[r]}
          </BareButton>
        </li>
      ))}
    </ul>
  );
}

/** A held answer: the tick, "Karar: …", the Brain, Geri al, and a paper line that runs out in 10 seconds. */
export function Folded({
  words,
  brain,
  hold,
  onUndo,
}: {
  words: string;
  brain?: ReactNode;
  hold: Hold;
  onUndo: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const held = hold.phase === "held";
  useEffect(() => {
    if (held) box.current?.querySelector<HTMLElement>("[data-undo]")?.focus();
  }, [held]);
  return (
    <div
      data-folded=""
      className="relative flex h-10 min-w-0 items-center gap-3 border border-grey-2 bg-grey-1 px-3"
    >
      <i
        aria-hidden="true"
        className="block h-1.5 w-2.5 flex-none -rotate-45 border-b-2 border-l-2 border-paper"
      />
      <p role="status" className="min-w-0 truncate text-name">
        {held ? words : T.sending}
      </p>
      {brain}
      {held && (
        <BareButton
          onPress={onUndo}
          data={["undo", ""]}
          className="ml-auto flex-none cursor-pointer text-name text-paper underline"
        >
          {T.undo}
        </BareButton>
      )}
      {held && (
        <i aria-hidden="true" className="hold-run absolute bottom-0 left-0 block h-px bg-paper" />
      )}
    </div>
  );
}

/** The sentence: a press opens the entry in the middle. */
function Sentence({ text, onOpen, big }: { text: string; onOpen: () => void; big: boolean }) {
  return (
    <BareButton
      onPress={onOpen}
      className={`line-clamp-2 cursor-pointer text-left hover:underline ${big ? "text-lead leading-6" : "text-name leading-5"}`}
    >
      {text}
    </BareButton>
  );
}

/** The refusal of a failed hold, under the answers. */
function Refused({ hold }: { hold: Hold | null }) {
  if (hold?.phase !== "failed") return null;
  return (
    <p role="alert" className="text-name text-grey-6">
      {refusal(hold.code)}
    </p>
  );
}

/** One entry, at the size of its step. */
export function EntryCard(props: CardProps) {
  const { entry, answers, colour, askedByMe, onAnswer, onOpen, tick, hidden } = props;
  const key = keyOf(entry);
  const hold = useHold(key);
  if (hidden) return null;
  if (hold && hold.phase !== "failed") {
    return (
      <li data-card={entry.id}>
        <Folded
          words={T.decided(hold.phase === "held" ? hold.decision : "")}
          brain={<BrainTag entry={entry} colour={colour} />}
          hold={hold}
          onUndo={() => cancelHold(key)}
        />
      </li>
    );
  }
  if (entry.line.kind === "file" || entry.line.kind === "upload")
    return (
      <FileCard
        entry={entry}
        answers={answers}
        colour={colour}
        onAnswer={onAnswer}
        onOpen={onOpen}
        tick={tick}
        hold={hold}
      />
    );
  const text = sentenceOf(entry.line, { askedByMe });
  const pick =
    entry.line.kind === "question" && entry.line.question
      ? entry.line.question.choices.find((c) => c.key === entry.line.question?.pick)?.label
      : undefined;
  if (entry.step === "note") {
    const value = valuesOf(entry.line)[0];
    return (
      <li
        data-card={entry.id}
        className="group flex h-10 min-w-0 items-center gap-3 border border-grey-2 bg-grey-1 px-3"
      >
        {tick && <Tick {...tick} />}
        <span className="lbl flex-none text-yellow">{kindWord(entry.line)}</span>
        <BrainTag entry={entry} colour={colour} />
        <span className="min-w-0 grow truncate text-name">{text}</span>
        {value && <span className="num flex-none text-grey-6">{value.value}</span>}
        <Answers answers={answers} onAnswer={onAnswer} size="S" />
        <Refused hold={hold} />
      </li>
    );
  }
  const full = entry.step === "stop" || entry.step === "approve";
  const edge =
    entry.line.kind === "danger"
      ? "border-l-2 border-l-risk"
      : entry.step === "stop"
        ? "border-l-2 border-l-yellow"
        : "";
  const values = full ? valuesOf(entry.line) : [];
  return (
    <li
      data-card={entry.id}
      data-step={entry.step}
      className={`group flex min-w-0 flex-col gap-4 border border-grey-2 bg-grey-1 hover:bg-grey-2 ${full ? "p-4" : "p-3"} ${edge}`}
    >
      <Top entry={entry} colour={colour} tick={tick} />
      <Sentence text={text} onOpen={onOpen} big={full} />
      {values.length > 0 && (
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          {values.map((v) => (
            <div key={v.label} className="grid gap-1">
              <dd className="text-head font-medium leading-none">{v.value}</dd>
              <dt className="lbl text-grey-5">{v.label}</dt>
            </div>
          ))}
        </dl>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Answers
          answers={answers}
          onAnswer={(a, r) => (a.act.type === "open" ? onOpen() : onAnswer(a, r))}
          pick={pick}
        />
        {full && (
          <BareButton
            onPress={onOpen}
            className="ml-auto h-8 cursor-pointer px-2 text-name text-grey-6 hover:text-paper"
          >
            {T.detail}
          </BareButton>
        )}
      </div>
      <Refused hold={hold} />
    </li>
  );
}

/**
 * Line E4 (sheet 09): one card a file, in the step Beyin soruyor. The file's sentence, its chip ("3 soru"), its folder
 * and age under it, and two answers: Sorulara bak (main, opens the window) and Hepsini onayla, which says what it does
 * before the press. An upload with questions in several files is one group card whose rows are those files.
 */
function FileCard({
  entry,
  answers,
  colour,
  onAnswer,
  onOpen,
  tick,
  hold,
}: Pick<CardProps, "entry" | "answers" | "colour" | "onAnswer" | "onOpen" | "tick"> & {
  hold: Hold | null;
}) {
  const line = entry.line;
  const file = line.file;
  const up = line.upload;
  const asks = file ? file.questions : (up?.rows.reduce((s, r) => s + r.questions, 0) ?? 0);
  const where = file?.folder ? `${file.folder} · ${age(line.created_at)}` : age(line.created_at);
  return (
    <li
      data-card={entry.id}
      data-step={entry.step}
      data-file={file ? "file" : "upload"}
      className="group flex min-w-0 flex-col gap-3 border border-grey-2 bg-grey-1 p-3 hover:bg-grey-2"
    >
      <Top entry={entry} colour={colour} tick={tick} chip={T.questions(asks)} />
      <Sentence text={sentenceOf(line)} onOpen={onOpen} big={false} />
      {up && (
        <ul aria-label={kindWord(line)} className="grid gap-1">
          {up.rows.map((r) => (
            <li key={r.record_id} className="flex min-w-0 items-center gap-3 text-name text-grey-6">
              <span className="min-w-0 grow truncate">{r.title}</span>
              <span className="num flex-none">{T.fileCount(r.questions)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="num text-name text-grey-5">{up ? age(line.created_at) : where}</p>
      <Answers
        answers={answers}
        onAnswer={(a, r) => (a.act.type === "open" ? onOpen() : onAnswer(a, r))}
      />
      {file && (
        <p className="text-name text-grey-5">{T.wouldDo(file.would.live, file.would.retire)}</p>
      )}
      <Refused hold={hold} />
    </li>
  );
}
