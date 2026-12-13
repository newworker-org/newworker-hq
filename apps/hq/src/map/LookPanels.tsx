// The insides of the two panels at the top right of the Map (F2): Görünüm (what the dots are
// coloured by) and Katmanlar (what shows). Each choice repaints the Map at once and the panel stays.

import { Switch } from "@base-ui/react/switch";
import type { KeyboardEvent, ReactNode } from "react";
import { AREA_BG } from "./colours.js";
import {
  HOLES_SENTENCE,
  KAYNAK_NO_TOPIC,
  LAYERS_RESET,
  NAMES_SENTENCE,
  NAMES_WORD,
  NO_TIES,
  NOT_READ,
  TIES_SENTENCE,
  TOPICS_BIG,
  TOPICS_SENTENCE,
  VIEW_SENTENCE,
} from "./keys.js";
import {
  COLOURING_WORD,
  COLOURINGS,
  type Colouring,
  FRESH_BG,
  LAYERS,
  type Layers,
  type Names,
  NEEDS_C2,
  SOURCE_BG,
  TRUST_BG,
} from "./look.js";

const fmt = (n: number) => n.toLocaleString("tr-TR");

/** Arrow keys inside a radio group: the next enabled radio is chosen and takes the focus. */
function arrows(event: KeyboardEvent<HTMLElement>) {
  const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
  const back = event.key === "ArrowUp" || event.key === "ArrowLeft";
  if (!forward && !back) return;
  event.preventDefault();
  const radios = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled])'),
  ];
  const at = radios.indexOf(document.activeElement as HTMLElement);
  const next = radios[(at + (forward ? 1 : -1) + radios.length) % radios.length];
  next?.focus();
  next?.click();
}

export function ViewPanel({
  value,
  onPick,
  hasC2,
  hasTopic,
  areaColours,
}: {
  value: Colouring;
  onPick: (c: Colouring) => void;
  hasC2: boolean;
  hasTopic: boolean;
  /** The colours (1 to 7) of this Brain's areas, largest first. */
  areaColours: number[];
}) {
  const swatches: Record<Colouring, readonly string[]> = {
    alan: areaColours.slice(0, 4).map((c) => AREA_BG[Math.min(Math.max(c, 1), 7) - 1] as string),
    güven: TRUST_BG,
    tazelik: FRESH_BG,
    kaynak: SOURCE_BG,
  };
  return (
    <div role="radiogroup" aria-label="Görünüm" onKeyDown={arrows} className="grid">
      {COLOURINGS.map((c) => {
        const off = NEEDS_C2.includes(c) && !hasC2;
        const chosen = value === c;
        const sentence = off
          ? NOT_READ
          : c === "kaynak" && !hasTopic
            ? KAYNAK_NO_TOPIC
            : VIEW_SENTENCE[c];
        return (
          // biome-ignore lint/a11y/useSemanticElements: a row that is one big button
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-disabled={off || undefined}
            tabIndex={chosen ? 0 : -1}
            onClick={() => !off && onPick(c)}
            className={`relative flex h-16 w-full items-center gap-3 px-3 text-left outline-none kfoc:outline-2 kfoc:-outline-offset-2 kfoc:outline-solid kfoc:outline-paper ${off ? "cursor-default" : "cursor-pointer hov:bg-grey-2"}`}
          >
            {chosen && (
              <i aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-0.5 bg-paper" />
            )}
            <span className="grid min-w-0 flex-1">
              <span
                className={`text-lead ${off ? "text-grey-4" : chosen ? "text-paper" : "text-grey-6"}`}
              >
                {COLOURING_WORD[c]}
              </span>
              <span
                className={
                  off ? "text-grey-4" : c === "kaynak" && !hasTopic ? "text-grey-6" : "text-grey-5"
                }
              >
                {sentence}
              </span>
            </span>
            <span aria-hidden="true" className={`flex flex-none gap-0.5 ${off ? "opacity-0" : ""}`}>
              {swatches[c].map((bg, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed short list
                <i key={i} className={`size-2 ${bg}`} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SwitchRow({
  label,
  count,
  sentence,
  on,
  closed,
  onChange,
  extra,
}: {
  label: string;
  count?: string;
  sentence: string;
  on: boolean;
  closed?: boolean;
  onChange: (on: boolean) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="grid min-w-0">
        <span className="text-lead text-paper">
          {label}
          {count && <span className="text-num ml-2 text-grey-5">{count}</span>}
        </span>
        <span className="text-grey-5">{sentence}</span>
        {extra}
      </div>
      <Switch.Root
        aria-label={label}
        checked={on && !closed}
        disabled={closed}
        onCheckedChange={onChange}
        className="relative mt-1 inline-flex h-4 w-8 flex-none cursor-pointer items-center border border-grey-3 bg-grey-3 p-px outline-none data-[checked]:border-paper data-[checked]:bg-paper data-[disabled]:cursor-default hov:border-grey-5 kfoc:outline-2 kfoc:outline-offset-2 kfoc:outline-solid kfoc:outline-paper"
      >
        <Switch.Thumb className="block size-3 bg-night transition-transform data-[checked]:translate-x-4" />
      </Switch.Root>
    </div>
  );
}

export function LayersPanel({
  layers,
  onChange,
  ties,
  holes,
  big,
}: {
  layers: Layers;
  onChange: (next: Layers) => void;
  /** The ties the Map read carries (0: no link in this Brain). */
  ties: number;
  holes: number;
  /** Above 300 topics: this Brain opened with topics only. */
  big: boolean;
}) {
  const changed = (Object.keys(LAYERS) as (keyof Layers)[]).some((k) => layers[k] !== LAYERS[k]);
  return (
    <div className="grid">
      <div className="pb-2">
        <div
          role="radiogroup"
          aria-label="Adlar"
          onKeyDown={arrows}
          className="grid h-8 grid-cols-3 border border-grey-3"
        >
          {(["yok", "büyükler", "hepsi"] as Names[]).map((n) => {
            const chosen = layers.names === n;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a joined button
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={chosen}
                tabIndex={chosen ? 0 : -1}
                onClick={() => onChange({ ...layers, names: n })}
                className={`cursor-pointer outline-none kfoc:outline-2 kfoc:-outline-offset-2 kfoc:outline-solid kfoc:outline-paper ${chosen ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2"}`}
              >
                {NAMES_WORD[n]}
              </button>
            );
          })}
        </div>
        <p className="mt-1 text-grey-5">{NAMES_SENTENCE}</p>
      </div>
      <div className="border-t border-grey-2">
        <SwitchRow
          label="Bağ çizgileri"
          count={ties > 0 ? `${fmt(ties)} bağ` : undefined}
          sentence={ties > 0 ? TIES_SENTENCE : NO_TIES}
          on={layers.ties}
          closed={ties === 0}
          onChange={(on) => onChange({ ...layers, ties: on })}
        />
        <SwitchRow
          label="Bilinmeyenler"
          count={fmt(holes)}
          sentence={HOLES_SENTENCE}
          on={layers.holes}
          onChange={(on) => onChange({ ...layers, holes: on })}
        />
        <SwitchRow
          label="Yalnız konular"
          sentence={TOPICS_SENTENCE}
          on={layers.topicsOnly}
          onChange={(on) => onChange({ ...layers, topicsOnly: on })}
          extra={
            big && layers.topicsOnly ? <span className="text-grey-6">{TOPICS_BIG}</span> : null
          }
        />
      </div>
      {changed && (
        <div className="border-t border-grey-2 pt-3">
          <button
            type="button"
            onClick={() => onChange({ ...LAYERS })}
            className="cursor-pointer text-paper underline outline-none kfoc:outline-2 kfoc:outline-offset-2 kfoc:outline-solid kfoc:outline-paper"
          >
            {LAYERS_RESET}
          </button>
        </div>
      )}
    </div>
  );
}

/** How many of the four layer choices differ from the default (the small count on the button). */
export const changedCount = (l: Layers) =>
  (Object.keys(LAYERS) as (keyof Layers)[]).filter((k) => l[k] !== LAYERS[k]).length;
