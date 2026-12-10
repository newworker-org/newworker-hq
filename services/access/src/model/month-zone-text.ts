// config/packages.yaml's month_time_zone from the file's text. No file reading here: the Worker bundles the file
// as text (src/worker.ts), Node reads it (./month-zone.ts).

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const shape = z.object({ month_time_zone: z.string().min(1) });

/** The zone the text names. A name Intl does not know is refused here, not at the first call. */
export function monthZoneFromText(text: string): string {
  const zone = shape.parse(load(text, { schema: CORE_SCHEMA })).month_time_zone;
  new Intl.DateTimeFormat("en", { timeZone: zone }); // throws RangeError on an unknown zone
  return zone;
}
