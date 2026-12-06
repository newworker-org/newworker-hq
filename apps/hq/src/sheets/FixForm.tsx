// The fix by hand, inside the fact sheet: the words and dates as they are, to be changed.
// Kaydet sends a new bilgi that replaces this one (POST claims/:id/replace); nothing is changed in
// place. Every refusal has one plain line, and what was typed stays.

import { replaceBody } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { button } from "../ui/bits.js";
import type { ClaimSheetData } from "./types.js";
import { FORM, SHORT_MAX } from "./words.js";

/** The longest body the service takes, read from the contract's own shape. */
export const BODY_MAX = replaceBody.shape.body.maxLength ?? Number.MAX_SAFE_INTEGER;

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
  const [from, setFrom] = useState(claim.true_from ?? "");
  const [to, setTo] = useState(claim.true_to ?? "");

  // The body and the short line the form shows are always sent, so what is saved is what the person
  // saw (left out, the service would cut a new short from the body). The dates go only when they
  // changed: a date left empty means "as it was", and a date cannot be taken away by this call.
  const changed = {
    body: body.trim() !== claim.body.trim(),
    short: short.trim() !== claim.short,
    true_from: from !== "" && from !== (claim.true_from ?? ""),
    true_to: to !== "" && to !== (claim.true_to ?? ""),
  };
  const any = Object.values(changed).some(Boolean);
  const endFrom = changed.true_from ? from : (claim.true_from ?? "");
  const endTo = changed.true_to ? to : (claim.true_to ?? "");
  const badDates = endFrom !== "" && endTo !== "" && endTo < endFrom;
  const tooLong = short.trim().length > SHORT_MAX;
  const empty = body.trim() === "";
  const shortEmpty = short.trim() === "";
  // The same check the service makes, with the contract's own number.
  const bodyTooLong = body.trim().length > BODY_MAX;
  const ready = any && !badDates && !tooLong && !empty && !bodyTooLong && !shortEmpty;

  const save = useMutation({
    mutationFn: () =>
      api.replaceClaim(slug, claim.id, {
        body: body.trim(),
        short: short.trim(),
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
        if (ready && !save.isPending) save.mutate();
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
          <span className="num">{FORM.shortCount(short.trim().length)}</span>
        </span>
        <input
          id={`${ids}-short`}
          value={short}
          maxLength={SHORT_MAX}
          onChange={(e) => setShort(e.target.value)}
          className={field}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label htmlFor={`${ids}-from`} className="grid gap-1 text-num text-grey-5">
          {FORM.from}
          <input
            id={`${ids}-from`}
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={field}
          />
        </label>
        <label htmlFor={`${ids}-to`} className="grid gap-1 text-num text-grey-5">
          {FORM.to}
          <input
            id={`${ids}-to`}
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={field}
          />
        </label>
      </div>
      {refusal !== null && (
        <p role="alert" className="text-name leading-normal text-risk">
          {refusal}
        </p>
      )}
      {refusal === null && !any && <p className="text-num text-grey-5">{FORM.nothing}</p>}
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
