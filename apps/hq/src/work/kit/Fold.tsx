// A row that opens in place: what is under it stands below its own line, so the eye does not leave the list.

import { type ReactNode, useState } from "react";
import { Icon } from "../../shell/icons.js";
import { BareButton } from "../../ui/parts/Bare.js";

export function Fold({
  head,
  label,
  children,
  className = "",
  start = false,
}: {
  head: ReactNode;
  /** Read out in place of the head's words. */
  label?: string;
  /** Drawn only once it is open. */
  children: () => ReactNode;
  /** Classes of the head's grid. */
  className?: string;
  start?: boolean;
}) {
  const [open, setOpen] = useState(start);
  return (
    <div className="border-b border-grey-2 last:border-b-0">
      <BareButton
        label={label}
        expanded={open}
        onPress={() => setOpen(!open)}
        className={`flex w-full items-center gap-3 px-4 text-left -outline-offset-2! hov:bg-grey-2 ${open ? "bg-grey-2" : ""}`}
      >
        <span className={`min-w-0 flex-1 py-2.5 ${className}`}>{head}</span>
        <span className={`flex-none text-grey-5 ${open ? "rotate-180" : ""}`}>
          <Icon name="down" size={14} />
        </span>
      </BareButton>
      {open && <div className="border-t border-grey-2 px-4 py-4">{children()}</div>}
    </div>
  );
}
