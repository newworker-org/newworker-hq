// The one fixed approval form (E4). Every kind of item uses it: its buttons are what DECISIONS_OF gives
// the kind, with fixed words. A "no" on a fact (Reddet on a waiting fact, Yanlış on a spot check)
// asks for one of the five reasons first. The body is checked with decideBodyFor before it is sent.

import {
  type decideBody,
  decideBodyFor,
  decisionsOf,
  GATE_FIX_MAX,
  type GateView,
  type QueueItemKind,
  REJECT_REASONS,
  type RejectReason,
} from "@hq/contracts";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { button } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Dialog } from "../ui/parts/Dialog.js";
import { Field } from "../ui/parts/Field.js";
import { workerWord } from "../ui/words.js";
import { type Draft, readDraft, writeDraft } from "./draft.js";
import { takeRefocus } from "./hold.js";
import { cutTitle, DECISION_WORD, GATE_REASON_WORD, GATE_WORD, REASON_WORD, W } from "./words.js";

export type DecideBody = z.input<typeof decideBody>;

/** True where this decision of this item rejects a fact and so needs a reason (the rule of decideBodyFor). */
export const needsReason = (kind: QueueItemKind, fact: boolean, decision: string): boolean =>
  (kind === "score" && decision === "wrong") || (fact && decision === "dismiss");

export function DecideForm({
  kind,
  fact,
  busy,
  message,
  onSend,
  files,
  words,
  draftKey,
  question,
  cap,
  gate,
}: {
  kind: QueueItemKind;
  /** A waiting fact: kind approve with a claim and no change set. */
  fact: boolean;
  busy: boolean;
  /** The sentence of the last refusal, if any. */
  message: string | null;
  /** `decision` is the button that was pressed; `words` is what that button says. */
  onSend: (body: DecideBody, decision: string, words: string) => void;
  /** A clash: the two files, so the buttons say which one stays and which one passes. */
  files?: { old: string; new: string };
  /** Words of the buttons that replace the fixed ones (a match: "Aynı şirket"). */
  words?: Record<string, string>;
  /** Where what the person typed is kept (sessionStorage), and read back when the form shows again. */
  draftKey?: string;
  /** A question item (A1.1): one button per choice; the agent's pick is the main one. */
  question?: { choices: { key: string; label: string }[]; pick: string };
  /** A spend item (A1.1): whether a new cap lifts it, and how many steps wait on it. */
  cap?: { raisable: boolean; waiting: number };
  /** A3.2: a team's gate: its four answers. */
  gate?: GateView;
}) {
  if (kind === "approve" && gate)
    return <GateForm gate={gate} busy={busy} message={message} onSend={onSend} />;
  // A question with no choices to show takes no decision here (the service would refuse one without a choice).
  if (kind === "question")
    return question ? (
      <ChoiceRow question={question} busy={busy} message={message} onSend={onSend} />
    ) : (
      <Refused message={message} />
    );
  if (kind === "spend") return <CapRow cap={cap} busy={busy} message={message} onSend={onSend} />;
  return (
    <FixedForm
      kind={kind}
      fact={fact}
      busy={busy}
      message={message}
      onSend={onSend}
      files={files}
      words={words}
      draftKey={draftKey}
    />
  );
}

type SendProps = {
  busy: boolean;
  message: string | null;
  onSend: (body: DecideBody, decision: string, words: string) => void;
};

function Refused({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="leading-normal text-grey-6">
      {message}
    </p>
  );
}

/** A step's question: the person picks one of its choices; that is the whole decision. */
function ChoiceRow({
  question,
  busy,
  message,
  onSend,
}: SendProps & { question: { choices: { key: string; label: string }[]; pick: string } }) {
  return (
    <div className="grid gap-3">
      <fieldset aria-label="Karar" className="flex min-w-0 flex-wrap gap-2">
        {question.choices.map((c) => (
          <Button
            key={c.key}
            kind={c.key === question.pick ? "main" : "quiet"}
            size="S"
            label={c.label}
            loading={busy}
            onPress={() => onSend({ decision: "choose", choice: c.key }, "choose", c.label)}
          />
        ))}
      </fieldset>
      <Refused message={message} />
    </div>
  );
}

/** The new cap is a number of dollars above nothing; the service refuses one not above the old cap. */
export const capOf = (typed: string): number | null => {
  const n = Number(typed.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A cap stopped the work: raise it (with the new number, when steps wait on it), or end the work. */
function CapRow({
  cap,
  busy,
  message,
  onSend,
}: SendProps & { cap?: { raisable: boolean; waiting: number } }) {
  const needsNumber = cap?.raisable === true && cap.waiting > 0;
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState<string | undefined>(undefined);
  const raise = () => {
    if (!needsNumber) return onSend({ decision: "approve" }, "approve", "Sınırı yükselt");
    const n = capOf(typed);
    if (n === null) return setWrong("Bir sayı yazın.");
    setWrong(undefined);
    onSend({ decision: "approve", cap_usd: n }, "approve", "Sınırı yükselt");
  };
  return (
    <div className="grid gap-3">
      <fieldset aria-label="Karar" className="flex min-w-0 flex-wrap gap-2">
        <Button
          size="S"
          label="Sınırı yükselt"
          pressed={asking}
          loading={busy}
          onPress={() => (needsNumber ? setAsking((a) => !a) : raise())}
        />
        <Button size="S" label="İşi bitir" loading={busy} onPress={() => setEnding(true)} />
      </fieldset>
      <Dialog
        open={ending}
        onOpenChange={setEnding}
        title="İşi bitir?"
        lines={["İş, çalışan adımın sonunda durur.", "Şimdiye kadar yapılan saklanır."]}
        act="İşi bitir"
        danger
        onAct={() => {
          setEnding(false);
          onSend({ decision: "dismiss" }, "dismiss", "İşi bitir");
        }}
      />
      {asking && (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <Field
            label="Yeni sınır ($)"
            value={typed}
            onChange={setTyped}
            onSend={raise}
            error={wrong}
          />
          <Button kind="main" size="S" label="Gönder" loading={busy} onPress={raise} />
        </div>
      )}
      <Refused message={message} />
    </div>
  );
}

/** Every other kind: the fixed buttons of DECISIONS_OF, and a reason first where a "no" rejects a fact. */
function FixedForm({
  kind,
  fact,
  busy,
  message,
  onSend,
  files,
  words,
  draftKey,
}: SendProps & {
  kind: QueueItemKind;
  fact: boolean;
  files?: { old: string; new: string };
  words?: Record<string, string>;
  draftKey?: string;
}) {
  const takes: readonly string[] = decisionsOf(kind);
  // What was typed before (a reload, a sign-in, Geri al) is still there.
  const [start] = useState<Draft | null>(() => (draftKey ? readDraft(draftKey) : null));
  const [asking, setAsking] = useState<string | null>(
    start?.decision && needsReason(kind, fact, start.decision) ? start.decision : null,
  );
  const [reason, setReason] = useState<RejectReason | null>(
    start?.reason && (REJECT_REASONS as readonly string[]).includes(start.reason)
      ? (start.reason as RejectReason)
      : null,
  );
  const [fix, setFix] = useState(start?.fix ?? "");
  const [short, setShort] = useState(start?.short ?? "");
  const unsent = start?.unsent === true;
  const row = useRef<HTMLFieldSetElement>(null);
  // Geri al gives the focus back to the button that was pressed.
  useEffect(() => {
    const back = draftKey && !busy ? takeRefocus(draftKey) : null;
    if (back === null) return;
    row.current?.querySelector<HTMLElement>(`[data-decision="${back}"]`)?.focus();
  }, [draftKey, busy]);
  const keep = (next: Partial<Draft>) => {
    if (!draftKey) return;
    const now = { decision: asking ?? undefined, reason: reason ?? undefined, fix, short, ...next };
    writeDraft(draftKey, {
      ...now,
      ...(unsent ? { unsent: true as const } : {}),
    });
  };
  const label = (decision: string): string => {
    const word = words?.[decision] ?? DECISION_WORD[decision] ?? decision;
    if (!files) return word;
    if (decision === "keep_old") return `${word}: ${cutTitle(files.old)}`;
    if (decision === "take_new") return `${word}: ${cutTitle(files.new)}`;
    return word;
  };
  const fullLabel = (decision: string): string => {
    const word = DECISION_WORD[decision] ?? decision;
    if (files && decision === "keep_old") return `${word}: ${files.old}`;
    if (files && decision === "take_new") return `${word}: ${files.new}`;
    return word;
  };

  const bodyOf = (decision: string): DecideBody => {
    if (!needsReason(kind, fact, decision)) return { decision };
    const body: DecideBody = { decision, ...(reason ? { reason } : {}) };
    if (fix.trim() !== "") {
      body.fix = { body: fix.trim(), ...(short.trim() !== "" ? { short: short.trim() } : {}) };
    }
    return body;
  };
  const press = (decision: string) => {
    if (needsReason(kind, fact, decision)) {
      const next = asking === decision ? null : decision;
      setAsking(next);
      keep({ decision: next ?? undefined });
      return;
    }
    send(decision);
  };
  const send = (decision: string) => {
    const body = bodyOf(decision);
    if (decideBodyFor(kind, fact).safeParse(body).success) onSend(body, decision, label(decision));
  };
  const ready = asking !== null && decideBodyFor(kind, fact).safeParse(bodyOf(asking)).success;

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (asking !== null && ready && !busy) send(asking);
      }}
    >
      {unsent && message === null && (
        <p role="status" className="leading-normal text-grey-6">
          {W.unsent}
        </p>
      )}
      <fieldset ref={row} aria-label="Karar" className="flex min-w-0 flex-wrap gap-2">
        {takes.map((decision) => (
          <button
            key={decision}
            type="button"
            data-decision={decision}
            title={fullLabel(decision) !== label(decision) ? fullLabel(decision) : undefined}
            disabled={busy}
            aria-pressed={needsReason(kind, fact, decision) ? asking === decision : undefined}
            className={`${button()} disabled:cursor-default disabled:text-grey-5 ${asking === decision ? "bg-grey-2" : ""}`}
            onClick={() => press(decision)}
          >
            {label(decision)}
          </button>
        ))}
      </fieldset>
      {asking !== null && (
        <>
          <div role="radiogroup" aria-label={W.reasonName} className="flex flex-wrap gap-2">
            {REJECT_REASONS.map((code) => (
              // biome-ignore lint/a11y/useSemanticElements: a chip, drawn as the buttons are
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={reason === code}
                className={`${button()} ${reason === code ? "border-paper bg-grey-2" : ""}`}
                onClick={() => {
                  setReason(code);
                  keep({ reason: code });
                }}
              >
                {REASON_WORD[code]}
              </button>
            ))}
          </div>
          <label className="grid gap-1">
            <span className="lbl text-grey-5">{W.fixBody}</span>
            <textarea
              rows={2}
              maxLength={4000}
              value={fix}
              onChange={(e) => {
                setFix(e.target.value);
                keep({ fix: e.target.value });
              }}
              className="resize-none border border-grey-3 bg-night p-2 leading-normal text-paper outline-none focus:border-paper"
            />
          </label>
          {fix.trim() !== "" && (
            <label className="grid gap-1">
              <span className="lbl text-grey-5">{W.fixShort}</span>
              <input
                type="text"
                maxLength={48}
                value={short}
                onChange={(e) => {
                  setShort(e.target.value);
                  keep({ short: e.target.value });
                }}
                className="h-7 border border-grey-3 bg-night px-2 text-paper outline-none focus:border-paper"
              />
            </label>
          )}
          <div>
            <button
              type="submit"
              disabled={!ready || busy}
              className={`${button(true)} disabled:cursor-default disabled:border-grey-3 disabled:bg-transparent disabled:text-grey-5`}
            >
              {W.send}
            </button>
          </div>
        </>
      )}
      {message !== null && (
        <p role="alert" className="leading-normal text-grey-6">
          {message}
        </p>
      )}
    </form>
  );
}

type GateAsk = "fix" | "send_back" | "reject" | null;

/**
 * A3.2: a team's gate. Onayla sends at once. Düzelt opens the draft to edit; Geri gönder asks which step and a note for
 * it; Reddet asks one of the five reasons, and a note if the person wants. Each sends with Gönder, checked first.
 */
function GateForm({ gate, busy, message, onSend }: SendProps & { gate: GateView }) {
  const [asking, setAsking] = useState<GateAsk>(null);
  // The whole draft, never cut: a longer one is said so and not sent.
  const [draft, setDraft] = useState(gate.after);
  // Nothing is picked for the person: no step and no reason until they choose one.
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<RejectReason | null>(null);
  const body = (): DecideBody | null => {
    if (asking === "fix") return { decision: "fix", draft };
    if (asking === "send_back") return { decision: "send_back", back_to: to ?? undefined, note };
    if (asking === "reject")
      return {
        decision: "reject",
        ...(reason ? { reason } : {}),
        ...(note.trim() !== "" ? { note } : {}),
      };
    return null;
  };
  const sent = body();
  const ready = sent !== null && decideBodyFor("approve", false, true).safeParse(sent).success;
  const send = () => {
    if (sent && ready && !busy && asking) onSend(sent, asking, DECISION_WORD[asking] ?? asking);
  };
  const open = (next: GateAsk) => {
    setAsking((a) => (a === next ? null : next));
    setNote("");
  };
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <fieldset aria-label="Karar" className="flex min-w-0 flex-wrap gap-2">
        <Button
          // One filled button: while a form is open its own Gönder is the main move, and Onayla is plain.
          {...(asking === null ? { kind: "main" as const } : {})}
          size="S"
          label={DECISION_WORD.approve ?? "Onayla"}
          loading={busy}
          onPress={() =>
            onSend({ decision: "approve" }, "approve", DECISION_WORD.approve ?? "Onayla")
          }
        />
        {(gate.fix === false
          ? (["send_back", "reject"] as const)
          : (["fix", "send_back", "reject"] as const)
        ).map((d) => (
          <Button
            key={d}
            size="S"
            label={DECISION_WORD[d] ?? d}
            pressed={asking === d}
            loading={busy}
            onPress={() => open(d)}
          />
        ))}
      </fieldset>
      {asking === "fix" && (
        <Field kind="many" label={GATE_WORD.edit} value={draft} onChange={setDraft} />
      )}
      {asking === "fix" && draft.length > GATE_FIX_MAX && (
        <p role="status" className="text-grey-6">
          {GATE_WORD.tooLong(draft.length)}
        </p>
      )}
      {asking === "send_back" && (
        <>
          <div role="radiogroup" aria-label={GATE_WORD.backTo} className="flex flex-wrap gap-2">
            {gate.back_to.map((s) => (
              // biome-ignore lint/a11y/useSemanticElements: a chip, drawn as the buttons are
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={to === s.id}
                className={`${button()} ${to === s.id ? "border-paper bg-grey-2" : ""}`}
                onClick={() => setTo(s.id)}
              >
                {workerWord(s.label)}
              </button>
            ))}
          </div>
          <Field
            kind="many"
            label={GATE_WORD.note}
            value={note}
            onChange={(v) => setNote(v.slice(0, 2000))}
          />
        </>
      )}
      {asking === "reject" && (
        <>
          <div role="radiogroup" aria-label={W.reasonName} className="flex flex-wrap gap-2">
            {REJECT_REASONS.map((code) => (
              // biome-ignore lint/a11y/useSemanticElements: a chip, drawn as the buttons are
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={reason === code}
                className={`${button()} ${reason === code ? "border-paper bg-grey-2" : ""}`}
                onClick={() => setReason(code)}
              >
                {GATE_REASON_WORD[code]}
              </button>
            ))}
          </div>
          <Field
            kind="many"
            label={GATE_WORD.rejectNote}
            value={note}
            onChange={(v) => setNote(v.slice(0, 2000))}
          />
        </>
      )}
      {asking !== null && (
        <div>
          <button
            type="submit"
            disabled={!ready || busy}
            className={`${button(true)} disabled:cursor-default disabled:border-grey-3 disabled:bg-transparent disabled:text-grey-5`}
          >
            {GATE_WORD.send}
          </button>
        </div>
      )}
      <Refused message={message} />
    </form>
  );
}
