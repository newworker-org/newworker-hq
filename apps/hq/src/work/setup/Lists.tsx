// The sections that are a list of things one takes in or leaves out: services, what the team makes, the stop rules with
// the two lists of companies they read.

import type { WorkSettings } from "@hq/contracts";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Check } from "../../ui/parts/Check.js";
import { Field } from "../../ui/parts/Field.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Word } from "../kit/Say.js";
import { useSetup } from "./Setup.js";

/** Lines from edge to edge of the part they stand in, a hairline between them. At its end they close it. */
export const Lines = ({ children, top = false }: { children: ReactNode; top?: boolean }) => (
  <ul data-edge="" className={`-mx-4 border-t border-grey-2 last:-mb-4 ${top ? "-mt-2" : ""}`}>
    {children}
  </ul>
);
/** The same for lines that open. */
export const Folds = ({ children }: { children: ReactNode }) => (
  <div data-edge="" className="-mx-4 border-t border-grey-2 px-4 last:-mb-4">
    {children}
  </div>
);
export const LineItem = ({ children }: { children: ReactNode }) => (
  <li className="border-b border-grey-2 px-4 last:border-b-0">{children}</li>
);

type Item = { key: string; name: string; on: boolean; says?: string; side?: ReactNode };
function OnOff({
  items,
  onChange,
}: {
  items: Item[];
  onChange?: (key: string, on: boolean) => void;
}) {
  return (
    <Lines>
      {items.map((item) => (
        <LineItem key={item.key}>
          <Check
            label={item.name}
            on={item.on}
            onChange={onChange && ((on) => onChange(item.key, on))}
            className="min-h-12 py-2"
          >
            <span className="flex items-center gap-4">
              <span className="grid min-w-0 flex-1">
                <span className={item.on ? "text-paper" : "text-grey-5"}>{item.name}</span>
                {item.says && <span className="text-grey-5">{item.says}</span>}
              </span>
              {item.side}
            </span>
          </Check>
        </LineItem>
      ))}
    </Lines>
  );
}

export function Services() {
  const { now, set, edit } = useSetup();
  return (
    <OnOff
      items={now.services.map((s) => ({ ...s, says: s.says }))}
      onChange={edit ? (key, on) => set({ services: { [key]: on } }) : undefined}
    />
  );
}

export function Outputs() {
  const { now, set, edit } = useSetup();
  return (
    <OnOff
      items={now.outputs.map((o) => ({ ...o, says: o.does }))}
      onChange={edit ? (key, on) => set({ outputs: { [key]: on } }) : undefined}
    />
  );
}

const EFFECT = { stop: "Durdurur", ask: "Size sorar", warn: "Uyarır" };
export function Rules() {
  const { now, set, edit } = useSetup();
  const [open, setOpen] = useState<"never" | "clients" | null>(null);
  const fold = (key: "never" | "clients") => ({
    open: open === key,
    onOpen: (next: boolean) => setOpen(next ? key : null),
  });
  return (
    <>
      <OnOff
        items={now.rules.map((r) => ({
          ...r,
          says: `${r.when}.`,
          side: <Word>{EFFECT[r.effect]}</Word>,
        }))}
        onChange={edit ? (key, on) => set({ rules: { [key]: on } }) : undefined}
      />
      <h3 className="pt-6 pb-2 font-medium">Kuralların baktığı listeler</h3>
      <Folds>
        <Fold name="Çalışmayacağınız şirketler" line={now.never.length} {...fold("never")}>
          <Companies
            list={now.never}
            asks="Neden?"
            add={(one) => set({ never: [...now.never, one] })}
            drop={(name) => set({ never: now.never.filter((one) => one.name !== name) })}
          />
        </Fold>
        <Fold name="Bugünkü müşterileriniz" line={now.clients.length} {...fold("clients")}>
          <Companies
            list={now.clients}
            add={({ name, address }) => set({ clients: [...now.clients, { name, address }] })}
            drop={(name) => set({ clients: now.clients.filter((one) => one.name !== name) })}
          />
        </Fold>
      </Folds>
    </>
  );
}

type Company = WorkSettings["never"][number];
export function Companies({
  list,
  asks,
  add,
  drop,
}: {
  list: (Omit<Company, "why"> & { why?: string })[];
  /** The label of the reason. None: no reason is kept. */
  asks?: string;
  add: (one: Company) => void;
  drop: (name: string) => void;
}) {
  const { edit } = useSetup();
  const empty = { name: "", address: "", why: "" };
  const [typed, setTyped] = useState(empty);
  const write = (key: keyof typeof empty) => (value: string) =>
    setTyped({ ...typed, [key]: value });
  const name = typed.name.trim();
  const ready =
    name.length > 1 &&
    (!asks || typed.why.trim().length > 2) &&
    !list.some((one) => one.name.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr"));
  const send = () => {
    if (!ready) return;
    add({ name, address: typed.address.trim() || null, why: typed.why.trim() });
    setTyped(empty);
  };
  return (
    <div className="grid grid-cols-1 gap-4">
      <ul>
        {list.map((one) => (
          <li key={one.name} className="flex min-h-9 items-center gap-4">
            <span className="grid min-w-0 flex-1 rail:grid-cols-[200px_1fr] rail:gap-4">
              <span className="truncate text-paper" title={one.address ?? undefined}>
                {one.name}
              </span>
              <span className="truncate text-grey-5">
                {one.why ?? one.address?.replace(/^https?:\/\//, "")}
              </span>
            </span>
            {edit && <Button size="S" label="Kaldır" onPress={() => drop(one.name)} />}
          </li>
        ))}
        {list.length === 0 && <li className="text-grey-5">Listede şirket yok.</li>}
      </ul>
      {edit && (
        <div className="grid items-end gap-3 rail:flex">
          <Field label="Şirket" value={typed.name} onChange={write("name")} className="flex-1" />
          <Field
            label="Sitesi"
            example="ornek.com"
            value={typed.address}
            onChange={write("address")}
            className="flex-1"
          />
          {asks && (
            <Field
              label={asks}
              value={typed.why}
              onChange={write("why")}
              onSend={send}
              className="flex-1"
            />
          )}
          <Button label="Listeye ekle" closed={!ready} onPress={send} className="h-8" />
        </div>
      )}
    </div>
  );
}
