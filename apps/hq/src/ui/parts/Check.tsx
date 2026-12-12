// Check: a plain tick box with its words on the right (design/README.md 11.4, beside Switch). Off is an empty square,
// on is a paper square with a tick. Used where a choice is not a setting that stays on, but a yes for one act
// (S3.3: "Bunları da taşı"). Built on Base UI's Checkbox.

import { Checkbox } from "@base-ui/react/checkbox";
import { useId, useState } from "react";
import { look, press } from "./state.js";

export function Check({
  label,
  on: startOn = false,
  onChange,
}: {
  label: string;
  on?: boolean;
  onChange?: (on: boolean) => void;
}) {
  const id = useId();
  const [on, setOn] = useState(startOn);
  return (
    <div data-part="check" className="flex items-center gap-3">
      <Checkbox.Root
        id={id}
        checked={on}
        onPointerDown={press.onPointerDown}
        onCheckedChange={(next) => {
          setOn(next);
          onChange?.(next);
        }}
        className={`flex size-4 flex-none cursor-pointer items-center justify-center border border-grey-4 bg-transparent data-[checked]:border-paper data-[checked]:bg-paper hov:border-grey-5 ${look.motion} ${look.focus}`}
      >
        <Checkbox.Indicator className="block text-night leading-none">
          <svg aria-hidden="true" viewBox="0 0 12 12" className="block size-3" fill="none">
            <path d="M2 6.5 4.8 9 10 3.5" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </Checkbox.Indicator>
      </Checkbox.Root>
      <label htmlFor={id} className="cursor-pointer text-grey-6">
        {label}
      </label>
    </div>
  );
}
