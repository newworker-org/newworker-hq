// Field: one line, many lines, with a picker inside, and the Sor field (design/README.md 11.4).
// M 32; many lines grow from 3 to 10 lines, then scroll; Sor is 48. Label above, no hint under.
// Copies Stripe: checked on leaving, never while typing, the value stays on error. And GitHub's
// comment box: Enter sends one line, Ctrl+Enter many. Esc clears what was typed since the focus
// came, Esc again leaves. Alt+↓ opens the picker inside.

import { Menu } from "@base-ui/react/menu";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { ErrorLine, LoadLine, WaitLine } from "./Busy.js";
import { MenuRow } from "./Menu.js";
import { LONG_WAIT_MS, look, type State, stateAttrs, useAfter } from "./state.js";

/** "day": a date, as 2026-12-25. The browser brings its own calendar. */
export type FieldKind = "one" | "many" | "picker" | "sor" | "day";

const BOX: Record<FieldKind, string> = {
  one: "h-8",
  picker: "h-8",
  day: "h-8",
  sor: "h-12 text-head",
  // 3 lines (72) to 10 lines (240), then it scrolls inside.
  many: "min-h-[72px] max-h-[240px] py-1.5 leading-6 field-sizing-content resize-none",
};

/** "28 Aralık 2026, Pzt", or null for what is no day. */
function inWords(day: string): string | null {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at)) return null;
  const say = (how: Intl.DateTimeFormatOptions) =>
    new Date(at).toLocaleDateString("tr", { ...how, timeZone: "UTC" });
  return `${say({ dateStyle: "long" })}, ${say({ weekday: "short" })}`;
}

export type FieldProps = {
  kind?: FieldKind;
  label: string;
  /** A grey-5 example in the empty box. */
  example?: string;
  value?: string;
  onChange?: (value: string) => void;
  /** Enter (one line) or Ctrl+Enter (many lines). */
  onSend?: (value: string) => void;
  /** Checked on leaving the field: a sentence of what to fix, or null. */
  check?: (value: string) => string | null;
  /** The picker inside ("Normal ⌄"): its choices and the one chosen. */
  choices?: string[];
  chosen?: string;
  onChoose?: (choice: string) => void;
  loading?: boolean;
  waitLine?: string;
  /** "Kaydedildi" in the label line, for 2 s. */
  saved?: boolean;
  error?: string;
  /** The label stays for screen readers and is not drawn (a search box whose example says it). */
  hideLabel?: boolean;
  /** A glyph at the start, inside the box (a search box's magnifier). */
  icon?: Parameters<typeof Icon>[0]["name"];
  /** Esc is not the field's: what was typed stays, and the window around it closes (the customer's pages keep it). */
  keepOnEsc?: boolean;
  /** At most this many letters. */
  max?: number;
  force?: State | "typing";
  className?: string;
};

export function Field({
  kind = "one",
  label,
  example,
  value: given,
  onChange,
  onSend,
  check,
  choices = ["Normal", "Derin"],
  chosen,
  onChoose,
  loading = false,
  waitLine = "Sunucu bekleniyor",
  saved = false,
  error: givenError,
  hideLabel = false,
  icon,
  keepOnEsc = false,
  max,
  force,
  className = "",
}: FieldProps) {
  const id = useId();
  const [own, setOwn] = useState(force === "typing" ? "Örnek Lojistik" : "");
  const value = given ?? own;
  const set = (next: string) => (onChange ? onChange(next) : setOwn(next));
  const atFocus = useRef("");
  const [checked, setChecked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(chosen ?? choices[0] ?? "");
  const long = useAfter(loading, LONG_WAIT_MS) || force === "loading-long";
  const busy = loading || force === "loading" || force === "loading-long";
  const forced = force === "typing" ? undefined : force;
  const error =
    forced === "error"
      ? (givenError ?? "Bu ad kullanılıyor. Başka bir ad yazın.")
      : (givenError ?? checked);
  const now: State = busy ? "loading" : error ? "error" : saved ? "done" : "rest";
  const showSaved = saved || forced === "done";

  const keys = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      if (keepOnEsc) return;
      // Esc clears what was typed since the focus came; Esc again leaves the field.
      // Esc clears; the window or flow around it must not close on the same key.
      if (value !== atFocus.current) {
        set(atFocus.current);
        event.preventDefault();
        event.stopPropagation();
      } else event.currentTarget.blur();
      return;
    }
    if (event.key === "ArrowDown" && event.altKey && kind === "picker") {
      setOpen(true);
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && !busy) {
      const sends = kind === "many" ? event.ctrlKey || event.metaKey : true;
      if (sends) {
        event.preventDefault();
        onSend?.(value);
      }
    }
  };

  // The browser writes a date the way its own language does. At rest ours says it in words.
  const words = kind === "day" ? inWords(value) : null;
  const common = {
    id,
    value,
    placeholder: example,
    "aria-invalid": error ? true : undefined,
    "aria-busy": busy || undefined,
    readOnly: busy,
    maxLength: max,
    onFocus: () => {
      atFocus.current = value;
    },
    // Checked on leaving, never while typing.
    onBlur: () => setChecked(check ? check(value) : null),
    onKeyDown: keys,
    className: `w-full min-w-0 bg-transparent ${icon ? "pr-3 pl-2" : "px-3"} outline-none ${busy ? "text-grey-5" : "text-paper"} ${BOX[kind]}`,
  };

  return (
    <div data-part="field" className={`grid gap-1.5 ${className}`}>
      <label
        htmlFor={id}
        className={
          hideLabel
            ? "sr-only"
            : "flex h-4 items-baseline justify-between gap-3 text-name text-grey-5"
        }
      >
        {label}
        {showSaved && <span aria-live="polite">Kaydedildi</span>}
      </label>
      <div
        {...stateAttrs(now, forced)}
        className={`relative flex items-stretch border bg-grey-1 ${look.motion} ${
          error ? "border-risk" : "border-grey-2 hov:border-grey-3"
        } focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-paper data-[force=focus]:outline-2 data-[force=focus]:outline-offset-2 data-[force=focus]:outline-solid data-[force=focus]:outline-paper`}
      >
        {icon && (
          <span aria-hidden="true" className="flex flex-none items-center pl-3 text-grey-5">
            <Icon name={icon} />
          </span>
        )}
        {kind === "many" ? (
          <textarea {...common} onChange={(e) => set(e.target.value)} />
        ) : (
          <input
            {...common}
            type={kind === "day" ? "date" : "text"}
            className={`${common.className} ${words ? "not-focus:text-transparent" : ""}`}
            onChange={(e) => set(e.target.value)}
          />
        )}
        {words && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center [input:focus+&]:hidden"
          >
            {words}
          </span>
        )}
        {kind === "picker" && (
          <Menu.Root open={open} onOpenChange={setOpen}>
            <Menu.Trigger
              aria-label={`Derinlik: ${pick}`}
              className={`lbl-plain flex flex-none cursor-pointer items-center gap-1 px-3 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus}`}
            >
              {pick}
              <Icon name="down" size={14} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner sideOffset={4} align="end" className={LAYER.menu}>
                <Menu.Popup
                  className={`min-w-[240px] border border-grey-2 bg-night py-1 outline-none ${look.closing}`}
                >
                  {choices.map((choice) => (
                    <Menu.Item
                      key={choice}
                      onClick={() => {
                        setPick(choice);
                        onChoose?.(choice);
                      }}
                      render={<MenuRow current={choice === pick}>{choice}</MenuRow>}
                    />
                  ))}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
        {busy && <LoadLine />}
        {busy && long && <WaitLine>{waitLine}</WaitLine>}
        {!busy && error && <ErrorLine>{error}</ErrorLine>}
      </div>
    </div>
  );
}
