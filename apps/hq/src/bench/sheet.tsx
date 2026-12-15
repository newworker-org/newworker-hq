// "Rapor sayfası" on the bench: the report sheet (src/reports/sheet/) drawn from four sample bodies.
// Sample words only, every name starts with "Örnek". A press on a source chip says which facts it opens.

import { useState } from "react";
import { SHEETS } from "../reports/sheet/fixtures.js";
import { Sheet } from "../reports/sheet/Sheet.js";
import type { Seat } from "./samples.js";

export const SHEET_STATES = ["lojistik", "guest", "thin", "is"] as const;
export type SheetState = (typeof SHEET_STATES)[number];

export function SheetSample({
  state,
  seat,
  wide,
}: {
  state: SheetState;
  seat: Seat;
  wide: boolean;
}) {
  const [opened, setOpened] = useState<string[]>([]);
  // The guest seat is shown the guest edition of the whole-Brain report.
  const { body, meta } = SHEETS[state === "lojistik" && seat === "guest" ? "guest" : state];
  return (
    <div className={`grid gap-3 ${wide ? "w-[2200px]" : "w-[1180px]"}`}>
      <Sheet body={body} meta={meta} guest={seat === "guest"} onClaims={setOpened} />
      <p role="status" className="num text-grey-5">
        {opened.length === 0
          ? "Bir kaynak etiketine basın."
          : `Açılacak bilgi: ${opened.join(", ")}`}
      </p>
    </div>
  );
}
