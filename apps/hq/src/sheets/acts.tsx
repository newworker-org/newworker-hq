// A person's acts on a fact (W5.3, contract lines C3 and C4): Onayla, Yanlış with its three reasons,
// Eski with a day, Başka konuya taşı, each one kept in Geçmişi and taken back by Geri al; and what
// rests on the fact ("Buna dayananlar") and what a fix would touch ("Bu neye dokunur").
// POST claims/:id/acts, POST claims/:id/acts/:act/undo, GET claims/:id/acts, GET claims/:id/rests.

import {
  type ClaimActBody,
  type ClaimActView,
  type ClaimRests,
  claimActReply,
  claimActsReply,
  claimRestsReply,
} from "@hq/contracts";
import { queryOptions, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiFailure, ask } from "../api/client.js";
import { claimQuery, mapQuery, queueQuery } from "../api/queries.js";
import { useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { readDates } from "../ui/read-dates.js";
import type { QueueLine } from "../waiting/types.js";
import { Block } from "./blocks.js";
import { clashOf } from "./clash.js";
import { readDay } from "./FixForm.js";
import { dayWords, period, ACT_WORDS as W, WORDS } from "./words.js";

const at = (slug: string, id: string) =>
  `/brains/${encodeURIComponent(slug)}/claims/${encodeURIComponent(id)}`;

/** The fact's acts, newest first: its Geçmişi. Under the fact's own key, so a new read of the fact reads them too. */
export const actsQuery = (slug: string, id: string) =>
  queryOptions({
    queryKey: ["brains", slug, "claim", id, "acts"],
    queryFn: async () => (await ask(claimActsReply, `${at(slug, id)}/acts`)).acts,
  });
/** What rests on the fact, and what a fix would touch. */
export const restsQuery = (slug: string, id: string) =>
  queryOptions({
    queryKey: ["brains", slug, "claim", id, "rests"],
    queryFn: async () => (await ask(claimRestsReply, `${at(slug, id)}/rests`)).rests,
  });

/**
 * The kinds of open item that name one fact. The unfiltered queue (E4) is one card a file for the Sorter's items, so
 * it cannot say which fact a line is about; with a kind the queue gives the items themselves, one a fact.
 */
const FACT_ITEM_KINDS = ["clash", "approve", "score"] as const;

/** The open Bekleyen item that names this fact, from the Brain's first 50 open items of each kind, or null. */
export function useOpenItem(slug: string, id: string, enabled: boolean): QueueLine | null {
  const reads = useQueries({
    queries: FACT_ITEM_KINDS.map((kind) => ({
      ...queueQuery({ brain: slug, kind, limit: 50 }),
      enabled,
    })),
  });
  for (const read of reads)
    for (const line of read.data?.items ?? []) if (clashOf(line, id) !== null) return line;
  return null;
}

/** Sends an act or its undo; on success every read of the Brain and Bekleyen is read again. */
export function useActs(slug: string, id: string) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ClaimActView | null>(null);
  /** The code of the last refusal, so the sheet can act on it (in_queue lets go of the Onayla step). */
  const [code, setCode] = useState<string | null>(null);
  // One call at a time, held in a ref: two quick presses come before `busy` has drawn.
  const sending = useRef(false);
  const fresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["brains", slug] }),
      client.invalidateQueries({ queryKey: ["queue"] }),
    ]);
  const send = async (body: ClaimActBody): Promise<boolean> => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError(null);
    setCode(null);
    try {
      const reply = await ask(claimActReply, `${at(slug, id)}/acts`, { method: "POST", body });
      setDone(reply.act);
      await fresh();
      return true;
    } catch (failed) {
      setError(refusal(failed, body.act));
      if (failed instanceof ApiFailure) setCode(failed.code);
      if (failed instanceof ApiFailure && failed.status === 409) {
        // The refusal says its own words (by its code); the reads say what changed.
        await fresh();
      }
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const undo = async (act: string): Promise<boolean> => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError(null);
    setCode(null);
    try {
      await ask(claimActReply, `${at(slug, id)}/acts/${encodeURIComponent(act)}/undo`, {
        method: "POST",
      });
      setDone(null);
      await fresh();
      return true;
    } catch (failed) {
      setError(failed instanceof ApiFailure && failed.status === 409 ? W.cannotUndo : W.failed);
      if (failed instanceof ApiFailure) setCode(failed.code);
      await fresh();
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return {
    send,
    undo,
    busy,
    error,
    code,
    done,
    clearDone: () => setDone(null),
    clearError: () => {
      setError(null);
      setCode(null);
    },
  };
}

function refusal(failed: unknown, act: ClaimActBody["act"]): string {
  if (!(failed instanceof ApiFailure)) return W.failed;
  if (failed.status === 400) return W.badDayRange;
  if (failed.status === 409)
    return W.refusedBy[failed.code] ?? (act === "confirm" ? W.refusedConfirm : W.refused);
  if (failed.status === 404) return W.gone;
  return W.failed;
}

/** One line for an act, as Geçmişi and the line after it say it. */
export function actLine(act: ClaimActView): string {
  switch (act.act) {
    case "confirm":
      return W.confirmed;
    case "wrong":
      return act.reason === "no_longer_true" && act.true_to !== null
        ? W.noLongerLine(dayWords(act.true_to))
        : W.wrongLine(act.reason === "source_wrong" ? W.sourceWrong : W.misread);
    case "close":
      return act.true_to !== null ? W.closedLine(dayWords(act.true_to)) : W.closed;
    case "move":
      return act.from_thing !== null && act.to_thing !== null
        ? W.movedLine(act.from_thing.name, act.to_thing.name)
        : W.moved;
  }
}

/** "Bu neye dokunur": what a fix would touch, as counts. */
export function Touch({ rests }: { rests: ClaimRests | undefined }) {
  if (rests === undefined) return null;
  const f = rests.fix;
  const parts = [
    f.answers > 0 ? W.touchAnswers(f.answers) : null,
    f.reports > 0 ? W.touchReports(f.reports) : null,
    f.card_fields > 0 ? W.touchCard(f.card_fields) : null,
    f.outputs > 0 ? W.touchOutputs(f.outputs) : null,
    f.facts > 0 ? W.touchFacts(f.facts) : null,
    f.items > 0 ? W.touchItems(f.items) : null,
  ].filter((x): x is string => x !== null);
  return (
    <section aria-label={W.touch} className="grid gap-1">
      <h4 className="lbl text-grey-5">{W.touch}</h4>
      <p className="text-name leading-normal text-grey-6">
        {parts.length > 0 ? `${parts.join(" · ")}.` : W.touchNone}
      </p>
    </section>
  );
}

/** "Buna dayananlar": the answers, report lines, card fields, outputs and facts that rest on it. */
export function Rests({
  rests,
  onFact,
}: {
  rests: ClaimRests | undefined;
  onFact: (id: string) => void;
}) {
  if (rests === undefined) return null;
  const lines = rests.reports.reduce((n, r) => n + r.lines, 0);
  const counts = [
    rests.answers.used > 0 ? W.restAnswers(rests.answers.used) : null,
    lines > 0 ? W.restLines(lines) : null,
    rests.card_fields.length > 0 ? W.restCard(rests.card_fields.length) : null,
    rests.outputs.length > 0 ? W.restOutputs(rests.outputs.length) : null,
  ].filter((x): x is string => x !== null);
  // A block is drawn only when its data exists: nothing resting on the fact, no block.
  if (counts.length === 0 && rests.facts.length === 0 && rests.hidden === 0) return null;
  return (
    <Block name={W.rests}>
      {
        <>
          {/* Counts only: the read gives no list behind them, so they are words, not buttons. */}
          {counts.length > 0 && <p className="num text-name text-grey-6">{counts.join(" · ")}</p>}
          {rests.card_fields.length > 0 && (
            <p className="text-num text-grey-5">
              {rests.card_fields.map((f) => f.label).join(" · ")}
            </p>
          )}
          {rests.facts.length > 0 && (
            <ul aria-label={W.restFacts} className="grid gap-1">
              {rests.facts.map((f) => (
                <li key={f.id}>
                  <Button kind="quiet" size="S" label={f.short} onPress={() => onFact(f.id)} />
                </li>
              ))}
            </ul>
          )}
          {rests.hidden > 0 && <p className="text-num text-grey-5">{W.restHidden(rests.hidden)}</p>}
        </>
      }
    </Block>
  );
}

/** Geçmişi's act lines, newest first; the one act Geri al may take back has the button. */
export function ActList({
  acts,
  busy,
  archived,
  onUndo,
  me = null,
  undoShownFor = null,
}: {
  acts: readonly ClaimActView[];
  busy: boolean;
  /** An archived Brain takes no act and no Geri al. */
  archived: boolean;
  onUndo: (act: string) => void;
  /** The reader's person id: their own rows say "Siz". */
  me?: string | null;
  /** The act whose Geri al already stands at the top of the sheet: its row is a record only. */
  undoShownFor?: string | null;
}) {
  return (
    <>
      {acts.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={a.undone !== null ? "line-through" : "text-paper"}>{actLine(a)}</span>
          <span className="num text-num text-grey-5">
            {[
              a.by === null ? null : a.by.id === me ? WORDS.youInHistory : a.by.name,
              dayWords(a.at.slice(0, 10)),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {a.undone !== null && <span className="text-num text-grey-5">{W.undone}</span>}
          {a.undoable && !archived && a.id !== undoShownFor && (
            <Button
              kind="quiet"
              size="S"
              label={W.undo}
              loading={busy}
              onPress={() => onUndo(a.id)}
            />
          )}
        </li>
      ))}
    </>
  );
}

export type ActMode = "wrong" | "close" | "move";
type Reason = "misread" | "source_wrong" | "no_longer_true";
const REASONS: Reason[] = ["misread", "source_wrong", "no_longer_true"];

/** Yanlış, Eski and taşı, in place under the sentence. */
export function ActForm({
  mode,
  slug,
  claim,
  rests,
  busy,
  error,
  onSend,
  onCancel,
}: {
  mode: ActMode;
  slug: string;
  claim: { id: string; about?: { id: string; name: string } | null };
  rests: ClaimRests | undefined;
  busy: boolean;
  error: string | null;
  onSend: (body: ClaimActBody) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState<Reason | null>(null);
  const [dayText, setDayText] = useState("");
  const [badDay, setBadDay] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  // Esc lets go of the form first (as Düzelt's does), and the focus starts inside it, so Esc never
  // falls through to close the whole panel.
  const { pin } = useKeyboard();
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => pin(() => cancel.current()), [pin]);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("button, input")?.focus();
  }, []);
  const map = useQuery({ ...mapQuery(slug), enabled: mode === "move" }).data;
  const needsDay = mode === "close" || reason === "no_longer_true";

  const submit = () => {
    if (mode === "wrong" && reason === null) return;
    let trueTo = "";
    if (needsDay) {
      const day = readDay(dayText);
      if (day === null || day === "") {
        setBadDay(W.badDay);
        return;
      }
      trueTo = day;
    }
    setBadDay(null);
    if (mode === "close") onSend({ act: "close", true_to: trueTo });
    else if (reason === "no_longer_true")
      onSend({ act: "wrong", reason: "no_longer_true", true_to: trueTo });
    else if (reason !== null) onSend({ act: "wrong", reason });
  };

  const q = find.trim().toLocaleLowerCase("tr");
  const topics =
    mode === "move"
      ? (map?.things ?? [])
          .filter((t) => t.id !== claim.about?.id)
          .filter((t) => q === "" || t.name.toLocaleLowerCase("tr").includes(q))
          .slice(0, 12)
      : [];

  return (
    <section
      ref={box}
      aria-label={mode === "wrong" ? W.wrong : mode === "close" ? W.old : W.move}
      className="grid gap-3 border border-grey-3 p-4"
    >
      {mode === "wrong" && (
        <fieldset className="grid gap-2">
          <legend className="lbl mb-1 text-grey-5">{W.why}</legend>
          {REASONS.map((r) => (
            <div key={r} className="grid gap-0.5">
              <Button
                kind={reason === r ? "main" : "quiet"}
                label={W.reasonName[r]}
                onPress={() => setReason(r)}
              />
              <p className="text-num leading-normal text-grey-5">{W.reasonWhat[r]}</p>
            </div>
          ))}
        </fieldset>
      )}
      {needsDay && (
        <Field
          label={W.untilDay}
          example={W.dayHint}
          value={dayText}
          onChange={setDayText}
          onSend={submit}
          error={badDay ?? undefined}
        />
      )}
      {mode === "move" && (
        <>
          <Field label={W.moveTo} example={W.findTopic} value={find} onChange={setFind} />
          <ul aria-label={W.topics} className="grid gap-1">
            {topics.map((t) => (
              <li key={t.id}>
                <Button
                  kind="quiet"
                  label={t.name}
                  loading={busy && picked === t.id}
                  onPress={() => {
                    setPicked(t.id);
                    onSend({ act: "move", thing_id: t.id });
                  }}
                />
              </li>
            ))}
            {map !== undefined && topics.length === 0 && (
              <li className="text-num text-grey-5">{W.noTopic}</li>
            )}
          </ul>
        </>
      )}
      {mode !== "move" && <Touch rests={rests} />}
      {error !== null && (
        <p role="alert" className="text-name text-paper">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* Kaldır or Eski yap stands only once a reason is chosen: a control that does nothing is never drawn. */}
        {(mode === "close" || (mode === "wrong" && reason !== null)) && (
          <Button
            kind="main"
            label={mode === "close" || reason === "no_longer_true" ? W.makeOld : W.remove}
            loading={busy}
            onPress={submit}
          />
        )}
        <Button kind="quiet" label={W.cancel} onPress={onCancel} />
      </div>
    </section>
  );
}

/** What rests on a fact, from its rests read's `fix` counts, zero counts left out. */
export function fixParts(rests: ClaimRests): string[] {
  const f = rests.fix;
  return [
    f.answers > 0 ? W.restAnswers(f.answers) : null,
    f.reports > 0 ? W.fixReports(f.reports) : null,
    f.card_fields > 0 ? W.restCard(f.card_fields) : null,
    f.outputs > 0 ? W.restOutputs(f.outputs) : null,
    f.facts > 0 ? W.fixFacts(f.facts) : null,
    f.items > 0 ? W.touchItems(f.items) : null,
  ].filter((x): x is string => x !== null);
}

/**
 * "Bu onay ne değiştirir": Onayla on a fact the reader wrote does not land at once (his ruling of
 * 10 Dec, 11:36 PM). In place of the foot: what the fact adds (its sentence and topic), or what it
 * replaces (the old sentence struck through above the new one, with their dates, and what rests on
 * the old one). Onayla here sends the act; Vazgeç and Esc send nothing.
 */
export function ConfirmOwn({
  slug,
  claim,
  older,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  slug: string;
  claim: {
    body: string;
    true_from: string | null;
    true_to: string | null;
    about?: { id: string; name: string } | null;
  };
  /** The fact this one replaces, or null. */
  older: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { pin } = useKeyboard();
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => pin(() => cancel.current()), [pin]);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("button")?.focus();
  }, []);
  const oldRead = useQuery({ ...claimQuery(slug, older ?? ""), enabled: older !== null });
  const old = oldRead.data?.claim;
  const oldRests = useQuery({ ...restsQuery(slug, older ?? ""), enabled: older !== null }).data;
  const parts = oldRests === undefined ? null : fixParts(oldRests);
  return (
    <section
      ref={box}
      aria-label={W.change}
      className="sticky -bottom-pad z-10 -mb-pad grid gap-3 border-t border-grey-2 bg-night pt-3 pb-pad"
    >
      <h4 className="lbl text-grey-5">{W.change}</h4>
      {older === null ? (
        <div className="grid gap-1">
          <p className="text-name text-grey-6">{W.adds}</p>
          <p className="text-name leading-normal text-paper">{readDates(claim.body)}</p>
          <p className="text-num text-grey-5">
            {claim.about != null ? W.topicLine(claim.about.name) : W.noTopicLine}
          </p>
        </div>
      ) : (
        <div className="grid gap-2">
          <p className="text-name text-grey-6">{W.replacesWhat}</p>
          {old === undefined && oldRead.isError && (
            <p className="text-name text-grey-6">{W.oldUnread}</p>
          )}
          {old !== undefined && (
            <div className="grid gap-0.5">
              <span className="lbl text-grey-5">{W.oldOne}</span>
              <p className="text-name leading-normal text-grey-6 line-through">
                {readDates(old.body)}
              </p>
              <span className="num text-num text-grey-5">{period(old.true_from, old.true_to)}</span>
            </div>
          )}
          <div className="grid gap-0.5">
            <span className="lbl text-grey-5">{W.newOne}</span>
            <p className="text-name leading-normal text-paper">{readDates(claim.body)}</p>
            <span className="num text-num text-grey-5">
              {period(claim.true_from, claim.true_to)}
            </span>
          </div>
          {parts !== null && (
            <p className="text-name text-grey-6">
              {parts.length > 0 ? W.onOld(parts.join(", ")) : W.nothingOnOld}
            </p>
          )}
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-name text-paper">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button kind="main" label={W.confirm} loading={busy} onPress={onConfirm} />
        <Button kind="quiet" label={W.cancel} onPress={onCancel} />
      </div>
    </section>
  );
}
