// Our private notes: a dashed frame and its name say that they are ours. They are never published.

import type { HubOursNote } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { peopleQuery } from "../api.js";
import { dayMonth, placeInTime } from "../dates.js";
import { useHubNav } from "../nav.js";
import { nameOf } from "../People.js";
import { useStageMarks } from "./api.js";
import { O } from "./words.js";

/** `about`: what a new one is about, as the window's address says it (NoteWindow). */
export function Notes({
  notes,
  about = null,
  stages = [],
}: {
  notes: HubOursNote[];
  about?: string | null;
  /** Where notes of several stages stand together, each says its own. */
  stages?: { no: number; name: string }[];
}) {
  const nav = useHubNav();
  const people = useQuery({
    ...peopleQuery,
    enabled: notes.some((one) => one.person !== null),
  }).data;
  const add = () => nav.open({ kind: "ours", name: "not", about });
  if (notes.length === 0)
    return <Button icon="plus" label={O.addNote} onPress={add} className="justify-self-start" />;
  return (
    <section aria-label={O.notes} className="grid gap-3 border border-dashed border-grey-4 p-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lead font-medium">{O.notes}</h2>
        <Button kind="icon" icon="plus" label={O.addNote} onPress={add} className="-my-1" />
      </div>
      <ul className="grid gap-1">
        {notes.map((one) => {
          const person = people?.theirs.find((p) => p.id === one.person);
          return (
            <li key={one.id}>
              <BareButton
                title={O.editNote}
                onPress={() => nav.open({ kind: "ours", name: "not", about: one.id })}
                className="-mx-2 grid w-full cursor-pointer px-2 py-1 text-left hov:bg-grey-2 prs:bg-grey-3"
              >
                <span className="text-pretty whitespace-pre-wrap">{one.text}</span>
                <span className="text-grey-5">
                  {[
                    person && nameOf(person),
                    stages.find((s) => s.no === one.stage)?.name,
                    one.by && nameOf(one.by),
                    dayMonth(placeInTime(one.at).day),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </BareButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function StageNotes({ no }: { no: number }) {
  const marks = useStageMarks(no);
  if (!marks) return null;
  return (
    <div className="grid border-t border-grey-2 p-6 max-rail:p-4">
      <Notes notes={marks.notes} about={`asama-${no}`} />
    </div>
  );
}
