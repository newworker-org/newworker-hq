// Select: one of a few in the place of its word: a cell of a table, a line of a form. The list opens under it, the letters
// and the arrows move in it. Built on Base UI's Select.

import { Select as Base } from "@base-ui/react/select";
import { useId } from "react";
import { Icon } from "../../shell/icons.js";
import { LAYER } from "../layers.js";
import { popupBox } from "./Menu.js";
import { look, press } from "./state.js";

export function Select<K extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  closed = false,
  wide = false,
}: {
  label: string;
  showLabel?: boolean;
  options: { key: K; name: string }[];
  value: K;
  onChange?: (key: K) => void;
  /** Can be read and not changed: the word alone. */
  closed?: boolean;
  /** As wide as its place, with an edge: in a form. Without: as wide as its word, in a cell. */
  wide?: boolean;
}) {
  const id = useId();
  const chosen = options.find((option) => option.key === value)?.name ?? "";
  if (closed || !onChange) return <span className="block truncate text-grey-6">{chosen}</span>;
  return (
    <span className={wide ? "grid min-w-0 gap-1.5" : "inline-grid max-w-full"}>
      <span id={id} className={showLabel ? "text-grey-5" : "sr-only"}>
        {label}
      </span>
      <Base.Root
        value={value}
        onValueChange={(next) => next !== null && onChange(next as K)}
        items={options.map((option) => ({ value: option.key, label: option.name }))}
        modal={false}
      >
        <Base.Trigger
          data-part="select"
          aria-labelledby={id}
          onPointerDown={press.onPointerDown}
          className={`flex h-8 min-w-0 cursor-pointer items-center gap-1.5 border text-paper hov:bg-grey-2 prs:bg-grey-3 data-[popup-open]:bg-grey-2 ${
            wide ? "justify-between border-grey-3 px-3" : "-ml-2 border-transparent px-2"
          } ${look.motion} ${look.focus}`}
        >
          <span className="truncate">{chosen}</span>
          <span aria-hidden="true" className="flex-none text-grey-5">
            <Icon name="down" size={14} />
          </span>
        </Base.Trigger>
        <Base.Portal>
          <Base.Positioner
            sideOffset={4}
            align="start"
            alignItemWithTrigger={false}
            className={LAYER.menu}
          >
            <Base.Popup className={`${popupBox} min-w-(--anchor-width) ${look.closing}`}>
              <Base.List className="max-h-[288px] overflow-y-auto outline-none">
                {options.map((option) => (
                  <Base.Item
                    key={option.key}
                    value={option.key}
                    className="relative flex h-8 cursor-pointer items-center px-3 whitespace-nowrap text-grey-6 outline-none select-none data-[highlighted]:bg-grey-2 data-[highlighted]:text-paper data-[selected]:text-paper"
                  >
                    {option.key === value && (
                      <i aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-paper" />
                    )}
                    <Base.ItemText>{option.name}</Base.ItemText>
                  </Base.Item>
                ))}
              </Base.List>
            </Base.Popup>
          </Base.Positioner>
        </Base.Portal>
      </Base.Root>
    </span>
  );
}
