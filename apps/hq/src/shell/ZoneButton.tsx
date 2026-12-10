// "Sabitle" for a zone: pressed it is Sabit (the zone takes its room), not pressed it is Gizli (a
// thin handle, and a rest of the pointer slides it over the page). The pin icon, as on the left strip,
// with its word on hover (the design thread, W2.1).

import { Icon } from "./icons.js";
import { useZone, type ZoneName } from "./zone.js";

export function ZoneButton({ zone, className = "" }: { zone: ZoneName; className?: string }) {
  const [mode, setMode] = useZone(zone);
  const pinned = mode === "pin";
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={zone === "side" ? "Yan paneli sabitle" : "Alt şeridi sabitle"}
      title={pinned ? "Sabit" : "Sabitle"}
      onClick={() => setMode(pinned ? "tuck" : "pin")}
      className={`grid size-7 cursor-pointer place-items-center text-grey-5 -outline-offset-2 hover:bg-grey-2 hover:text-paper aria-pressed:text-paper ${className}`}
    >
      <Icon name="pin" filled={pinned} />
    </button>
  );
}
