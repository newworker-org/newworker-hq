// The people of the set-up: who is in and with what right, and the invitation of the next one.

import { type WorkInvite, type WorkPeople, workPeople } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Select } from "../../ui/parts/Select.js";
import { useSend } from "../api.js";
import { Ask } from "../kit/Ask.js";
import { peopleQuery, sentenceOf } from "./calls.js";

const NEW: WorkInvite = { name: "", email: "", role: "decider" };

export function Crew() {
  return (
    <Ask of={useQuery(peopleQuery)} rows={3}>
      {(data) => <Inside {...data} />}
    </Ask>
  );
}

function Inside({ people, invited, roles }: WorkPeople) {
  const [who, setWho] = useState(NEW);
  const invite = useSend<WorkInvite, WorkPeople>(workPeople, () => "people/invite");
  const write = (key: "name" | "email") => (value: string) => setWho({ ...who, [key]: value });
  const name = (key: string | null) => roles.find((one) => one.key === key)?.name ?? "Rolü yok";
  const ready = who.name.trim().length > 1 && /\S+@\S+\.\S+/.test(who.email);
  const may = roles.find((one) => one.key === who.role)?.may ?? [];
  const rows = [
    ...people.map((one) => ({ ...one, says: one.you ? `${name(one.role)}, siz` : name(one.role) })),
    ...invited.map((one) => ({ ...one, says: `${name(one.role)}, davet gönderildi` })),
  ];
  return (
    <div className="grid gap-6">
      <ul className="border-t border-grey-2">
        {rows.map((one) => (
          <li
            key={one.id}
            className="flex min-h-11 flex-wrap items-center gap-x-4 border-b border-grey-2 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate font-medium">{one.name}</span>
            <span className="min-w-0 flex-1 truncate text-grey-5 max-rail:hidden">{one.email}</span>
            <span className="text-grey-6">{one.says}</span>
          </li>
        ))}
      </ul>
      <section aria-label="Kişi davet et" className="grid gap-3">
        <div className="grid items-end gap-3 rail:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_160px_auto]">
          <Field label="Adı soyadı" value={who.name} onChange={write("name")} max={200} />
          <Field label="E-posta" value={who.email} onChange={write("email")} max={254} />
          <Select
            label="Rolü"
            showLabel
            wide
            options={roles}
            value={who.role}
            onChange={(role) => setWho({ ...who, role })}
          />
          <Button
            label="Davet et"
            closed={!ready}
            loading={invite.isPending}
            onPress={() => ready && invite.mutate(who, { onSuccess: () => setWho(NEW) })}
          />
        </div>
        <p role="status" className="text-grey-5">
          {invite.error ? (
            <span className="text-(--nw-late-word)">{sentenceOf(invite.error)}</span>
          ) : (
            may.length > 0 && `${name(who.role)}: ${may.join(", ")}`
          )}
        </p>
      </section>
    </div>
  );
}
