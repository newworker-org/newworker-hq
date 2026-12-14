// Composer: the one bar of the prospect's page, "Beyne sor" (screen book sitting 2, D1). 720 wide (800 on the wide
// screen), 56 tall: the speech icon, the label, the field, a count from 400 characters, and the send button, which is
// yellow only while there is text. When the link can take no more questions, one sentence stands in place of the
// field. No logo in or near it.

import { type FormEvent, type Ref, useId } from "react";
import { Glyph } from "./Glyph.js";
import { look, press } from "./state.js";

export const COMPOSER_COUNT_FROM = 400;

export type ComposerProps = {
  label: string;
  /** The grey-5 example in the empty field; it is also the field's name for a screen reader. */
  example: string;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** The send button's tip and name ("Gönder"). */
  sendLabel: string;
  /** Typing stops here. */
  max: number;
  /** The count at the field's right ("437 / 500"), from 400 characters. */
  count?: (n: number, max: number) => string;
  /** In place of the field: why no question can be asked. */
  off?: string;
  /** A press on the bar, or the focus coming to the field. The page decides whether anything opens. */
  onOpen?: () => void;
  inputRef?: Ref<HTMLInputElement>;
};

export function Composer({
  label,
  example,
  value,
  onChange,
  onSend,
  sendLabel,
  max,
  count,
  off,
  onOpen,
  inputRef,
}: ComposerProps) {
  const id = useId();
  const can = value.trim() !== "" && !off;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (can) onSend();
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a press on the bar only brings the field into focus; the field has its own keys
    <form
      onSubmit={submit}
      onClick={() => onOpen?.()}
      data-part="composer"
      className="flex h-14 w-[720px] max-w-[calc(100%-32px)] items-center gap-3 border border-grey-3 bg-grey-1 pr-2.5 pl-4 focus-within:border-paper not-focus-within:hover:border-grey-4 min-[2200px]:w-[800px]"
    >
      <span className="flex-none text-grey-5">
        <Glyph name="ask" />
      </span>
      {off ? (
        <p role="status" className="min-w-0 flex-1 text-name text-grey-6">
          {off}
        </p>
      ) : (
        <>
          <label htmlFor={id} className="lbl flex-none text-grey-5">
            {label}
          </label>
          <input
            id={id}
            ref={inputRef}
            type="text"
            value={value}
            maxLength={max}
            placeholder={example}
            aria-label={example}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange(event.target.value)}
            onFocus={() => onOpen?.()}
            className="h-11 min-w-0 flex-1 bg-transparent pl-1 text-lead text-paper outline-none"
          />
          {count && value.length > COMPOSER_COUNT_FROM && (
            <span className="num flex-none text-grey-5">{count(value.length, max)}</span>
          )}
          <button
            type="submit"
            aria-label={sendLabel}
            title={sendLabel}
            disabled={!can}
            onPointerDown={press.onPointerDown}
            className={`flex size-8 flex-none items-center justify-center border ${look.motion} ${look.focus} ${
              can
                ? "cursor-pointer border-yellow bg-yellow text-night"
                : "border-grey-2 text-grey-4"
            }`}
          >
            <Glyph name="go" />
          </button>
        </>
      )}
    </form>
  );
}
