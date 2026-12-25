// Our private notes: a dashed frame and its name say that they are ours. They are never published.

import type { HubOursNote } from "@hq/contracts";
import { dayMonth, placeInTime } from "../dates.js";
import { nameOf } from "../People.js";
import { useStageMarks } from "./api.js";
import { O } from "./words.js";

export function Notes({ notes }: { notes: HubOursNote[] }) {
  if (notes.length === 0) return null;
  return (
    <section aria-label={O.notes} className="grid gap-3 border border-dashed border-grey-4 p-4">
      <h2 className="text-lead font-medium">{O.notes}</h2>
      <ul className="grid gap-3">
        {notes.map((one) => (
          <li key={one.id} className="grid">
            <span className="text-pretty whitespace-pre-wrap">{one.text}</span>
            <span className="text-grey-5">
              {one.by ? `${nameOf(one.by)}, ` : ""}
              {dayMonth(placeInTime(one.at).day)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StageNotes({ no }: { no: number }) {
  const notes = useStageMarks(no)?.notes ?? [];
  if (notes.length === 0) return null;
  return (
    <div className="border-t border-grey-2 p-6 max-rail:p-4">
      <Notes notes={notes} />
    </div>
  );
}
