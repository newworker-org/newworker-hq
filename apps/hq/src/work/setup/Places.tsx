// Where the team looks: families of sources, each opening to its places. What no switch can open says why in its row.

import { useState } from "react";
import { Check } from "../../ui/parts/Check.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Glyph } from "../kit/Say.js";
import { Folds, LineItem, Lines } from "./Lists.js";
import { isRead, isShut, type Place } from "./patch.js";
import { useSetup } from "./Setup.js";

const WHY: Record<string, string> = {
  permission: "Sahibinin izni gerekiyor",
  person: "Programlara kapalı, bir kişi bakabilir",
  door: "Üyelik gerekiyor",
  off: "Kapalı",
};

export function Places() {
  const { now } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  const families = [...new Set(now.places.map((place) => place.family))];
  return (
    <Folds>
      {families.map((family) => {
        const places = now.places.filter((place) => place.family === family);
        return (
          <Fold
            key={family}
            name={family}
            line={`${places.filter(isRead).length} / ${places.length} açık`}
            open={open === family}
            onOpen={(next) => setOpen(next ? family : null)}
          >
            <Lines top>
              {places.map((place) => (
                <LineItem key={place.key}>
                  <Row place={place} />
                </LineItem>
              ))}
            </Lines>
          </Fold>
        );
      })}
    </Folds>
  );
}

function Row({ place }: { place: Place }) {
  const { base, set, edit } = useSetup();
  const was = base.places.find((one) => one.key === place.key);
  if (isShut(place))
    return (
      <div className="flex min-h-10 items-center gap-3 py-2">
        <span className="grid size-4 flex-none place-items-center">
          <Glyph name="lock" />
        </span>
        <span className="grid min-w-0 flex-1 rail:grid-cols-[1fr_1fr] rail:gap-4">
          <span className="text-grey-5">{place.name}</span>
          <span className="text-grey-5">{place.reason ?? WHY[place.state]}</span>
        </span>
      </div>
    );
  return (
    <Check
      label={place.name}
      on={place.on}
      onChange={edit ? (on) => set({ places: { [place.key]: on } }) : undefined}
      className="min-h-10 py-2"
    >
      <span className="flex gap-4">
        <span className={`flex-1 ${place.on ? "text-grey-7" : "text-grey-5"}`}>{place.name}</span>
        <span className="text-grey-5">
          {was && was.on !== place.on
            ? `Değiştirildi, varsayılan ${was.on ? "açık" : "kapalı"}`
            : place.required && "Gerekli"}
        </span>
      </span>
    </Check>
  );
}
