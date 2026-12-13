// Chip and count (design/README.md 11.4): S 24; a number always with its label; the yellow square
// only when something is alive or needs you; a chip that narrows a list goes with × or Backspace. Copies
// GitHub's counters and Linear's chips.

import { Icon } from "../../shell/icons.js";
// The one yellow square of the app (design/README.md 2): reused, never drawn again here.
import { NeedsMark } from "../../waiting/Item.js";
import { look, press, type State, stateAttrs } from "./state.js";

/** "3 bekliyor": a number and its word, never a bare number. `needs` adds the yellow square. */
export function Count({ n, word, needs = false }: { n: number; word: string; needs?: boolean }) {
  return (
    <span data-part="count" className="lbl-plain inline-flex h-6 items-center gap-1.5 text-grey-6">
      {needs && <NeedsMark />}
      <b className="font-medium text-paper">{n.toLocaleString("tr")}</b> {word}
    </span>
  );
}

/** A chip: S 24, a quiet edge. A chip that narrows a list carries × and goes with Backspace too. */
export function Chip({
  label,
  onRemove,
  force,
}: {
  label: string;
  onRemove?: () => void;
  force?: State;
}) {
  if (!onRemove) {
    return (
      <span
        data-part="chip"
        className="lbl-plain inline-flex h-6 items-center border border-grey-2 px-2 text-grey-6"
      >
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-part="chip"
      {...stateAttrs("rest", force)}
      aria-label={`${label} süzgecini kaldır`}
      onPointerDown={press.onPointerDown}
      onClick={onRemove}
      onKeyDown={(event) => {
        if (event.key === "Backspace" || event.key === "Delete") onRemove();
      }}
      className={`lbl-plain inline-flex h-6 cursor-pointer items-center gap-1 border border-grey-3 pr-1 pl-2 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus}`}
    >
      {label}
      <Icon name="close" size={14} />
    </button>
  );
}
