// Menu: the account menu, "…", "Daha ⌄" (design/README.md 11.4). Rows S 24, 240 to 400 wide, at
// most 12 rows in sight, then a search box first. Opens on press, under its button, in 180.
// Copies Linear: the mouse and the keys light the same row; Esc closes and gives the focus back.
// Built on Base UI's Menu. `MenuRows` is the same popup drawn in place, for the bench.

import { Menu as Base } from "@base-ui/react/menu";
import { Tooltip } from "@base-ui/react/tooltip";
import type { LucideIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { look, press, type State, stateAttrs } from "./state.js";

/** One row of a menu or picker: S 24. Lit the same for the mouse and the keys (data-highlighted). */
export function MenuRow({
  current = false,
  lit = false,
  keyed = false,
  children,
  className = "",
  ...rest
}: ComponentProps<"div"> & { current?: boolean; lit?: boolean; keyed?: boolean }) {
  return (
    <div
      {...rest}
      data-lit={lit || keyed || undefined}
      data-keyed={keyed || undefined}
      aria-current={current || undefined}
      className={`relative flex h-6 cursor-pointer items-center gap-2 px-3 whitespace-nowrap text-grey-6 outline-none data-[highlighted]:bg-grey-2 data-[highlighted]:text-paper data-[lit]:bg-grey-2 data-[lit]:text-paper data-[keyed]:outline-2 data-[keyed]:-outline-offset-2 data-[keyed]:outline-solid data-[keyed]:outline-paper aria-[current]:text-paper ${className}`}
    >
      {current && (
        <i aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-0.5 bg-paper" />
      )}
      {children}
    </div>
  );
}

/** The popup's box: 240 to 400 wide, 12 rows of 24 in sight, then it scrolls. */
export const popupBox =
  "min-w-[240px] max-w-[400px] border border-grey-2 bg-night py-1 outline-none rise-in";

export type MenuItem = {
  label: string;
  onPick?: () => void;
  current?: boolean;
  /** A switch row: a small square, filled when on, hollow when off. The menu stays open. */
  on?: boolean;
  /** A thin line above this row, to part one set of rows from the next. */
  divider?: boolean;
  /** A switch that cannot be pressed now, with the word why beside it ("bağ yok"). */
  closed?: string;
};

/** The trigger's look: a quiet S or M button, or the "…" icon. */
const trigger = `lbl-plain inline-flex h-8 flex-none cursor-pointer items-center gap-1 border border-grey-3 px-3 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 data-[popup-open]:bg-grey-2 data-[popup-open]:text-paper ${look.motion} ${look.focus}`;

/** Words that can be changed where they stand: they look as they read, and answer the hand. */
export const wordTrigger = `-mx-1 inline-flex min-w-0 max-w-full cursor-pointer items-center px-1 text-left hov:bg-grey-2 prs:bg-grey-3 data-[popup-open]:bg-grey-2 ${look.motion} ${look.focus}`;

export function Menu({
  label,
  items,
  dots = false,
  glyph: Glyph,
  small = false,
  words,
  force,
}: {
  /** The trigger is these words of the page: what stands there is changed with a press. `label` says what it is. */
  words?: ReactNode;
  /** An icon trigger, as an icon Button draws it: the label is read out and shown on hover. */
  glyph?: LucideIcon;
  /** S 24: in bars, rows and tab rows. */
  small?: boolean;
  /** The trigger's word ("Daha"), or the name read out for "…". */
  label: string;
  items: MenuItem[];
  /** The "…" trigger. */
  dots?: boolean;
  force?: State;
}) {
  const [query, setQuery] = useState("");
  const many = items.length > 12;
  const shown = many
    ? items.filter((item) =>
        item.label.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")),
      )
    : items;
  return (
    <Base.Root onOpenChange={(open) => open || setQuery("")}>
      {Glyph ? (
        <Tooltip.Root>
          <Tooltip.Trigger
            delay={500}
            render={
              <Base.Trigger
                data-part="menu"
                {...stateAttrs("rest", force)}
                aria-label={label}
                onPointerDown={press.onPointerDown}
                className={`${trigger} w-8 justify-center border-transparent px-0`}
              >
                <Glyph
                  aria-hidden="true"
                  size={16}
                  strokeWidth={1.6}
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                  className="flex-none"
                />
              </Base.Trigger>
            }
          />
          <Tooltip.Portal>
            <Tooltip.Positioner sideOffset={6} className={LAYER.menu}>
              <Tooltip.Popup className="lbl-plain bg-paper px-2 py-1 text-night">
                {label}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>
      ) : words ? (
        <Base.Trigger
          data-part="menu"
          title={label}
          onPointerDown={press.onPointerDown}
          className={wordTrigger}
        >
          {words}
        </Base.Trigger>
      ) : (
        <Base.Trigger
          data-part="menu"
          {...stateAttrs("rest", force)}
          aria-label={dots ? label : undefined}
          onPointerDown={press.onPointerDown}
          className={`${trigger} ${small ? "h-6" : ""} ${dots ? `${small ? "w-6" : "w-8"} justify-center border-transparent px-0` : ""}`}
        >
          {dots ? "…" : label}
          {!dots && <Icon name="down" size={14} />}
        </Base.Trigger>
      )}
      <Base.Portal>
        <Base.Positioner sideOffset={4} align="start" className={LAYER.menu}>
          <Base.Popup className={`${popupBox} ${look.closing}`}>
            {many && <MenuSearch focus value={query} onChange={setQuery} />}
            <div className="max-h-[288px] overflow-y-auto">
              {shown.length === 0 ? (
                <p className="flex h-6 items-center px-3 text-grey-5">Bulunamadı</p>
              ) : (
                shown.map((item) => (
                  <div
                    key={item.label}
                    className={item.divider ? "mt-1 border-t border-grey-2 pt-1" : ""}
                  >
                    {item.on === undefined ? (
                      <Base.Item
                        onClick={item.onPick}
                        render={<MenuRow current={item.current}>{item.label}</MenuRow>}
                      />
                    ) : (
                      <Base.CheckboxItem
                        checked={item.on}
                        disabled={item.closed !== undefined}
                        onCheckedChange={() => item.onPick?.()}
                        render={
                          <MenuRow
                            className={
                              item.closed !== undefined ? "cursor-default text-grey-4" : ""
                            }
                          >
                            <i
                              aria-hidden="true"
                              data-on={item.on || undefined}
                              className="size-2 flex-none border border-current data-[on]:bg-current"
                            />
                            {item.label}
                            {item.closed !== undefined && (
                              <span className="ml-auto pl-3 text-grey-5">{item.closed}</span>
                            )}
                          </MenuRow>
                        }
                      />
                    )}
                  </div>
                ))
              )}
            </div>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

/** The search box at the top of a long menu or picker: typing filters. */
export function MenuSearch({
  value,
  onChange,
  onKeyDown,
  focus = false,
}: {
  /** Take the focus when it appears (a real popup), not on the bench. */
  focus?: boolean;
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: ComponentProps<"input">["onKeyDown"];
}) {
  return (
    <div className="flex h-8 items-center gap-2 border-b border-grey-2 px-3 text-grey-5">
      <Icon name="search" size={14} />
      <input
        // biome-ignore lint/a11y/noAutofocus: the search box is where a long menu starts.
        autoFocus={focus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // The menu's own keys (↑ ↓ Enter Esc) still reach it; letters stay in the box.
          if (event.key.length === 1) event.stopPropagation();
          onKeyDown?.(event);
        }}
        placeholder="Ara"
        aria-label="Ara"
        className="h-full min-w-0 flex-1 bg-transparent text-paper outline-none"
      />
    </div>
  );
}

/** The open popup drawn in place, for the bench: a row lit by the mouse or the keys, the current one marked. */
export function MenuRows({
  items,
  lit,
  keys,
  search,
  empty = false,
}: {
  items: MenuItem[];
  lit?: number;
  /** The row the keys reached: lit, and ringed as keyboard focus is. */
  keys?: number;
  search?: string;
  empty?: boolean;
}) {
  return (
    <div data-part="menu-open" className={`${popupBox} w-[240px]`}>
      {search !== undefined && (
        <div className="flex h-8 items-center gap-2 border-b border-grey-2 px-3 text-grey-5">
          <Icon name="search" size={14} />
          <span className={search ? "text-paper" : ""}>{search || "Ara"}</span>
        </div>
      )}
      {empty ? (
        <p className="flex h-6 items-center px-3 text-grey-5">Bulunamadı</p>
      ) : (
        items.map((item, i) => (
          <MenuRow key={item.label} lit={i === lit} keyed={i === keys} current={item.current}>
            {item.label}
          </MenuRow>
        ))
      )}
    </div>
  );
}

/** A row that picks one of a short list (the bench's parts list): a MenuRow that is a button. */
export function PickRow({
  current,
  onPick,
  children,
}: {
  current: boolean;
  onPick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onPointerDown={press.onPointerDown}
      onClick={onPick}
      className={`relative flex h-6 w-full cursor-pointer items-center px-3 text-left whitespace-nowrap text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 aria-[current]:bg-grey-2 aria-[current]:text-paper ${look.motion} ${look.focus} -outline-offset-2`}
    >
      {current && (
        <i aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-0.5 bg-paper" />
      )}
      {children}
    </button>
  );
}
