// Tabs (design/README.md 11.4): words S 24, 16 apart, a count in grey-5. A tab is an address. The
// selected line slides in 180. Overflow goes into "Daha ⌄", never sideways. Copies GitHub's
// repository tabs. Built on Base UI's Tabs: its indicator gives the line its place.

import { Tabs as Base } from "@base-ui/react/tabs";
import { Menu } from "./Menu.js";
import { look, press, type State, stateAttrs } from "./state.js";

export type TabItem = { label: string; href: string; count?: number };

export function Tabs({
  items,
  value,
  onChange,
  fit = items.length,
  force,
  label = "Sekmeler",
}: {
  items: TabItem[];
  /** The href of the selected tab. */
  value: string;
  onChange?: (href: string) => void;
  /** How many fit; the rest go into "Daha ⌄" in their order. */
  fit?: number;
  /** The bench: one tab forced into one state. */
  force?: { index: number; state: State };
  label?: string;
}) {
  const shown = items.slice(0, fit);
  const rest = items.slice(fit);
  return (
    <div data-part="tabs" className="flex h-6 items-center gap-4">
      <Base.Root value={value} onValueChange={(next) => onChange?.(String(next))}>
        <Base.List aria-label={label} className="relative flex h-6 items-center gap-4">
          {shown.map((item, i) => (
            <Base.Tab
              key={item.href}
              value={item.href}
              nativeButton={false}
              {...stateAttrs("rest", force?.index === i ? force.state : undefined)}
              onPointerDown={press.onPointerDown}
              render={
                // A tab is an address: a link the browser can open in a new tab.
                <a
                  href={item.href}
                  onClick={(event) => {
                    if (onChange && !event.metaKey && !event.ctrlKey) event.preventDefault();
                  }}
                />
              }
              className={`lbl-plain flex h-6 cursor-pointer items-center gap-1.5 text-grey-6 hov:text-paper prs:text-grey-5 data-[active]:text-paper data-[st=selected]:text-paper ${look.motion} ${look.focus}`}
            >
              {item.label}
              {item.count !== undefined && (
                <span className="num text-grey-5">{item.count.toLocaleString("tr")}</span>
              )}
            </Base.Tab>
          ))}
          <Base.Indicator className="absolute bottom-0 left-(--active-tab-left) h-0.5 w-(--active-tab-width) bg-paper transition-[left,width]" />
        </Base.List>
      </Base.Root>
      {rest.length > 0 && (
        <Menu
          small
          label="Daha"
          items={rest.map((item) => ({
            label: item.label,
            current: item.href === value,
            onPick: () => onChange?.(item.href),
          }))}
        />
      )}
    </div>
  );
}
