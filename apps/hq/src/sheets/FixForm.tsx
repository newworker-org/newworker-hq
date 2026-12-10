// The fix by hand, inside the fact sheet: the words and dates as they are, to be changed.
// Kaydet sends a new bilgi that replaces this one (POST claims/:id/replace); nothing is changed in
// place. Every refusal has one plain line, and what was typed stays.

import { replaceBody } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { button } from "../ui/bits.js";
import type { ClaimSheetData } from "./types.js";
import { dayWords, FORM, SHORT_MAX } from "./words.js";

/** The longest body the service takes, read from the contract's own shape. */
export const BODY_MAX = replaceBody.shape.body.maxLength ?? Number.MAX_SAFE_INTEGER;

/**
 * A day as a Turkish reader writes it, "31.03.2027", to the contract's "2027-03-31". Empty stays empty;
 * anything else that is not a real day is null. The field is plain text, so every browser shows the
 * same gün.ay.yıl (a date field shows the browser's own order).
 */
export function readDay(text: string): string | null {
  const t = text.trim();
  if (t === "") return "";
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (m === null) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d)
    return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const field =
  "w-full border border-grey-3 bg-night px-2.5 py-2 text-name text-paper outline-none focus:border-grey-6";

export function FixForm({
  slug,
  claim,
  onDone,
  onCancel,
}: {
  slug: string;
  claim: ClaimSheetData;
  /** The new bilgi's id, once it is written. */
  onDone(id: string): void;
  onCancel(): void;
}) {
  const queries = useQueryClient();
  const ids = useId();
  const [body, setBody] = useState(claim.body);
  const [short, setShort] = useState(claim.short);
  // The person has typed in "Kısa hali": only then is it theirs. Otherwise a changed body gets a new short
  // line from the service (it cuts one from the body), and the field says so.
  const [shortTouched, setShortTouched] = useState(false);
  const [fromText, setFrom] = useState(claim.true_from ? dayWords(claim.true_from) : "");
  const [toText, setTo] = useState(claim.true_to ? dayWords(claim.true_to) : "");
  const fromDay = readDay(fromText);
  const toDay = readDay(toText);
  const badDay = fromDay === null || toDay === null;
  const from = fromDay ?? "";
  const to = toDay ?? "";

  // The dates go only when they changed: a date left empty means "as it was", and a date cannot be taken
  // away by this call. The short line goes as the form shows it, unless the body changed and the person
  // left the short line alone (or emptied it): then the service writes a new one from the body.
  const bodyChanged = body.trim() !== claim.body.trim();
  const fromBody = bodyChanged && !shortTouched;
  const shownShort = fromBody ? "" : short;
  const shortGiven = shownShort.trim() !== "";
  const changed = {
    body: bodyChanged,
    short: shortGiven && shownShort.trim() !== claim.short,
    true_from: from !== "" && from !== (claim.true_from ?? ""),
    true_to: to !== "" && to !== (claim.true_to ?? ""),
  };
  const any = Object.values(changed).some(Boolean);
  const endFrom = changed.true_from ? from : (claim.true_from ?? "");
  const endTo = changed.true_to ? to : (claim.true_to ?? "");
  const badDates = endFrom !== "" && endTo !== "" && endTo < endFrom;
  const tooLong = shownShort.trim().length > SHORT_MAX;
  const empty = body.trim() === "";
  // An empty short line is refused only when the body did not change (else it is cut from the body).
  const shortEmpty = !shortGiven && !bodyChanged;
  // The same check the service makes, with the contract's own number.
  const bodyTooLong = body.trim().length > BODY_MAX;
  const ready = any && !badDay && !badDates && !tooLong && !empty && !bodyTooLong && !shortEmpty;
  // One call a save: a ref is set on the first submit (isPending is state, and two submits in one tick
  // both see it false), and let go of when the call fails.
  const sent = useRef(false);
  const message = useRef<HTMLParagraphElement>(null);

  const save = useMutation({
    mutationFn: () =>
      api.replaceClaim(slug, claim.id, {
        body: body.trim(),
        ...(shortGiven ? { short: shownShort.trim() } : {}),
        ...(changed.true_from ? { true_from: from } : {}),
        ...(changed.true_to ? { true_to: to } : {}),
      }),
    onSuccess: (reply) => {
      // The Map, the counts and every thing and bilgi of this Brain are asked for again. The new
      // bilgi shows at once; it does not wait for the Map.
      void queries.invalidateQueries({ queryKey: ["brains", slug] });
      onDone(reply.claim.id);
    },
    onError: (error) => {
      sent.current = false;
      // The bilgi may have changed or gone while the form was open: ask for it again, so the sheet
      // shows what is true now. What was typed stays in the form.
      const code = failureCode(error);
      if (code === "bad_request" || code === "not_found") {
        void queries.invalidateQueries({ queryKey: ["brains", slug, "claim", claim.id] });
      }
    },
  });

  const refusal = save.isError
    ? (FORM.refused[failureCode(save.error)] ?? FORM.other)
    : empty
      ? FORM.bodyEmpty
      : badDay
        ? FORM.badDay
        : badDates
          ? FORM.badDates
          : tooLong
            ? FORM.tooLong
            : bodyTooLong
              ? FORM.bodyTooLong(BODY_MAX)
              : shortEmpty
                ? FORM.shortEmpty
                : null;

  return (
    <form
      aria-label={FORM.title}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) {
          // Nothing is sent; the line that says why gets the focus.
          message.current?.focus();
          return;
        }
        if (sent.current) return;
        sent.current = true;
        save.mutate();
      }}
      onKeyDown={(e) => {
        // Esc lets go of the form first, and only then of the panel.
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      className="grid gap-3 border border-grey-3 p-3"
    >
      <p className="text-num text-grey-5">{FORM.rule}</p>
      <label htmlFor={`${ids}-body`} className="grid gap-1 text-num text-grey-5">
        <span className="flex justify-between">
          {FORM.body}
          <span className="num">{FORM.bodyCount(body.trim().length, BODY_MAX)}</span>
        </span>
        <textarea
          id={`${ids}-body`}
          // biome-ignore lint/a11y/noAutofocus: the person pressed Düzelt to type here
          autoFocus
          rows={5}
          maxLength={BODY_MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={`${field} resize-y leading-normal`}
        />
      </label>
      <label htmlFor={`${ids}-short`} className="grid gap-1 text-num text-grey-5">
        <span className="flex justify-between">
          {FORM.short}
          <span className="num">{FORM.shortCount(shownShort.trim().length)}</span>
        </span>
        <input
          id={`${ids}-short`}
          value={shownShort}
          maxLength={SHORT_MAX}
          onChange={(e) => {
            setShortTouched(true);
            setShort(e.target.value);
          }}
          className={field}
        />
        {fromBody && <span className="text-num text-grey-5">{FORM.shortFromBody}</span>}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label htmlFor={`${ids}-from`} className="grid gap-1 text-num text-grey-5">
          {FORM.from}
          <input
            id={`${ids}-from`}
            type="text"
            inputMode="numeric"
            placeholder={FORM.dayHint}
            value={fromText}
            onChange={(e) => setFrom(e.target.value)}
            className={field}
          />
        </label>
        <label htmlFor={`${ids}-to`} className="grid gap-1 text-num text-grey-5">
          {FORM.to}
          <input
            id={`${ids}-to`}
            type="text"
            inputMode="numeric"
            placeholder={FORM.dayHint}
            value={toText}
            onChange={(e) => setTo(e.target.value)}
            className={field}
          />
        </label>
      </div>
      {refusal !== null && (
        <p
          ref={message}
          tabIndex={-1}
          role="alert"
          className="text-name leading-normal text-risk outline-none"
        >
          {refusal}
        </p>
      )}
      {refusal === null && !any && (
        <p ref={message} tabIndex={-1} className="text-num text-grey-5 outline-none">
          {FORM.nothing}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          aria-disabled={!ready || save.isPending}
          className={`${button(true)} aria-disabled:cursor-default aria-disabled:opacity-100 aria-disabled:border-grey-3 aria-disabled:bg-grey-3 aria-disabled:text-grey-5`}
        >
          {save.isPending ? FORM.saving : FORM.save}
        </button>
        <button type="button" onClick={onCancel} className={button()}>
          {FORM.cancel}
        </button>
      </div>
    </form>
  );
}
