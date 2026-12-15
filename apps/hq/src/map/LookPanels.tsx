// The inside of the one panel at the top right of the Map (F2, B2): Görünüm, in four blocks. Renk
// (what the dots are coloured by), Yalnız göster (what is taken away), Katmanlar (what shows) and
// Sıfırla. Each choice repaints the Map at once and the panel stays.

import { Switch } from "@base-ui/react/switch";
import type { KeyboardEvent, ReactNode } from "react";
import { AREA_BG } from "./colours.js";
import {
  BLOCK_COLOUR,
  BLOCK_LAYERS,
  BLOCK_ONLY,
  FILTER_OLD,
  HOLES_SENTENCE,
  KAYNAK_NO_TOPIC,
  LOOK_RESET,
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
  FILTERS,
  type Filters,
  LAYERS,
  type Layers,
  type Names,
  NEEDS_ATTENTION,
  NEEDS_C2,
  RAMP_BG,
  SOURCE_BG,
  STATE_BG,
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

function ColourBlock({
  value,
  onPick,
  hasC2,
  hasAttention,
  hasTopic,
  areaColours,
}: {
  value: Colouring;
  onPick: (c: Colouring) => void;
  hasC2: boolean;
  hasAttention: boolean;
  hasTopic: boolean;
  /** The colours (1 to 7) of this Brain's areas, largest first. */
  areaColours: number[];
}) {
  const swatches: Record<Colouring, readonly string[]> = {
    alan: areaColours.slice(0, 4).map((c) => AREA_BG[Math.min(Math.max(c, 1), 7) - 1] as string),
    durum: STATE_BG.slice(0, 5),
    dikkat: RAMP_BG,
    yas: RAMP_BG,
    kaynak: SOURCE_BG,
  };
  return (
    <div role="radiogroup" aria-label={BLOCK_COLOUR} onKeyDown={arrows} className="grid">
      {COLOURINGS.map((c) => {
        const off =
          (NEEDS_C2.includes(c) && !hasC2) || (NEEDS_ATTENTION.includes(c) && !hasAttention);
        const chosen = value === c;
        const noTopic = c === "kaynak" && !hasTopic;
        const sentence = off
          ? NOT_READ
          : noTopic
            ? KAYNAK_NO_TOPIC
            : chosen
              ? VIEW_SENTENCE[c]
              : null;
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
            className={`relative flex w-full items-center gap-3 px-3 py-1.5 text-left outline-none kfoc:outline-2 kfoc:-outline-offset-2 kfoc:outline-solid kfoc:outline-paper ${off ? "cursor-default" : "cursor-pointer hov:bg-grey-2"}`}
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
              {sentence && (
                <span className={off ? "text-grey-4" : noTopic ? "text-grey-6" : "text-grey-5"}>
                  {sentence}
                </span>
              )}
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
  sentence?: string;
  on: boolean;
  closed?: boolean;
  onChange: (on: boolean) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <div className="grid min-w-0">
        <span className="text-lead text-paper">
          {label}
          {count && <span className="text-num ml-2 text-grey-5">{count}</span>}
        </span>
        {sentence && <span className="text-grey-5">{sentence}</span>}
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

function BlockHead({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3 id={id} className="lbl mb-1 text-grey-5">
      {children}
    </h3>
  );
}

export function LookPanel({
  value,
  onPick,
  hasC2,
  hasAttention,
  hasTopic,
  areaColours,
  filters,
  onFilters,
  oldCount,
  layers,
  onLayers,
  ties,
  holes,
  big,
  onReset,
}: {
  value: Colouring;
  onPick: (c: Colouring) => void;
  hasC2: boolean;
  hasAttention: boolean;
  hasTopic: boolean;
  areaColours: number[];
  filters: Filters;
  onFilters: (next: Filters) => void;
  /** How many topics "6 aydan eski" would leave. */
  oldCount: number;
  layers: Layers;
  onLayers: (next: Layers) => void;
  /** The ties the Map read carries (0: no link in this Brain). */
  ties: number;
  holes: number;
  /** Above 300 topics: this Brain opened with topics only. */
  big: boolean;
  onReset: () => void;
}) {
  return (
    <div className="grid gap-3">
      <section aria-labelledby="look-colour">
        <BlockHead id="look-colour">{BLOCK_COLOUR}</BlockHead>
        <ColourBlock
          value={value}
          onPick={onPick}
          hasC2={hasC2}
          hasAttention={hasAttention}
          hasTopic={hasTopic}
          areaColours={areaColours}
        />
      </section>
      <section aria-labelledby="look-only" className="border-t border-grey-2 pt-3">
        <BlockHead id="look-only">{BLOCK_ONLY}</BlockHead>
        <SwitchRow
          label={FILTER_OLD}
          count={fmt(oldCount)}
          on={filters.old}
          onChange={(old) => onFilters({ ...filters, old })}
        />
      </section>
      <section aria-labelledby="look-layers" className="border-t border-grey-2 pt-3">
        <BlockHead id="look-layers">{BLOCK_LAYERS}</BlockHead>
        <LayersBlock layers={layers} onChange={onLayers} ties={ties} holes={holes} big={big} />
      </section>
      <div className="border-t border-grey-2 pt-3">
        <button
          type="button"
          onClick={onReset}
          className="cursor-pointer text-paper underline outline-none kfoc:outline-2 kfoc:outline-offset-2 kfoc:outline-solid kfoc:outline-paper"
        >
          {LOOK_RESET}
        </button>
      </div>
    </div>
  );
}

function LayersBlock({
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
          label="Bağlar"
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
    </div>
  );
}

/** How many choices differ from the default (the small count on the button): layers, filters and a colouring. */
export const changedCount = (
  l: Layers,
  f: Filters = FILTERS,
  colouring: Colouring = "alan",
  base: Colouring = "alan",
) =>
  (Object.keys(LAYERS) as (keyof Layers)[]).filter((k) => l[k] !== LAYERS[k]).length +
  (Object.keys(FILTERS) as (keyof Filters)[]).filter((k) => f[k] !== FILTERS[k]).length +
  (colouring !== base ? 1 : 0);
