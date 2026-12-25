// The row under the bar, the same on both sides: the pages of the hub, or the places of the Panel. On a phone the first
// ones stand there and the rest in "Daha". The one that is open always stands in sight: there it takes the last place.

import { type TabItem, Tabs } from "../ui/parts/Tabs.js";
import { useNarrow } from "./narrow.js";

const FIT = 3;

export function SideTabs({
  items,
  value,
  onChange,
  label,
}: {
  items: TabItem[];
  value: string;
  onChange: (href: string) => void;
  label: string;
}) {
  const narrow = useNarrow();
  const first = items.slice(0, FIT);
  const open = items.find((one) => one.href === value);
  const shown =
    !narrow || !open || first.includes(open)
      ? items
      : [
          ...first.slice(0, -1),
          open,
          ...items.filter((one) => one !== open && !first.slice(0, -1).includes(one)),
        ];
  return (
    <div className="flex h-11 flex-none items-center border-b border-grey-2 bg-grey-1 px-4.5 max-rail:px-4">
      <Tabs
        items={shown}
        fit={narrow ? FIT : items.length}
        value={value}
        onChange={onChange}
        label={label}
      />
    </div>
  );
}
