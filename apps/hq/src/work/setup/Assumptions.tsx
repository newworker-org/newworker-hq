// What the team believes about the company, one by one: right, not quite, or not to be used. What nobody has confirmed
// stands first; what is settled waits behind a line.

import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Word } from "../kit/Say.js";
import { date } from "../say.js";
import { Folds, LineItem, Lines } from "./Lists.js";
import type { Assumption } from "./patch.js";
import { useSetup } from "./Setup.js";

export function Assumptions() {
  const { base, now } = useSetup();
  const [open, setOpen] = useState(false);
  // Where a thing stands is decided by what it was: an answer never moves the row under the hand.
  const guess = new Set(base.assumptions.filter((a) => a.state === "guess").map((a) => a.key));
  const first = now.assumptions.filter((a) => guess.has(a.key));
  const settled = now.assumptions.filter((a) => !guess.has(a.key));
  if (first.length === 0) return <Rows list={settled} />;
  return (
    <>
      <Rows list={first} />
      {settled.length > 0 && (
        <Folds>
          <Fold
            name="Daha önce yanıtladıklarınız"
            line={settled.length}
            open={open}
            onOpen={setOpen}
          >
            <Rows list={settled} top />
          </Fold>
        </Folds>
      )}
    </>
  );
}

const Rows = ({ list, top }: { list: Assumption[]; top?: boolean }) => (
  <Lines top={top}>
    {list.map((one) => (
      <LineItem key={one.key}>
        <Row one={one} />
      </LineItem>
    ))}
  </Lines>
);

const host = (address: string) => address.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const STATE = { guess: "Onaylanmadı", confirmed: "Doğru", rejected: "Kullanılmıyor" };

function Row({ one }: { one: Assumption }) {
  const { set, edit } = useSetup();
  const [typed, setTyped] = useState<string | null>(null);
  const answer = (state: Assumption["state"], says?: string) =>
    set({ assumptions: { [one.key]: { state, ...(says ? { says } : {}) } } });
  const ready = typed !== null && typed.trim().length > 2;
  const save = () => {
    if (!ready) return;
    answer("confirmed", typed.trim());
    setTyped(null);
  };
  return (
    <div className="grid gap-2 py-3">
      <div className="grid gap-x-6 gap-y-2 rail:grid-cols-[1fr_auto]">
        <div className="grid min-w-0 gap-0.5">
          <p className={one.state === "rejected" ? "text-grey-5 line-through" : "text-paper"}>
            {one.says}
          </p>
          <p className="lbl-plain whitespace-normal text-grey-5">
            {[
              one.about,
              one.from && host(one.from),
              one.on && date(one.on),
              one.by && `${one.by} onayladı`,
              one.carries && `Etkilediği yer: ${one.carries}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {edit && typed === null ? (
          <div className="flex gap-2">
            <Button
              size="S"
              label="Doğru"
              pressed={one.state === "confirmed"}
              onPress={() => answer("confirmed")}
            />
            <Button size="S" label="Düzelt" onPress={() => setTyped(one.says)} />
            <Button
              size="S"
              label="Kullanma"
              pressed={one.state === "rejected"}
              onPress={() => answer("rejected")}
            />
          </div>
        ) : (
          typed === null && <Word>{STATE[one.state]}</Word>
        )}
      </div>
      {typed !== null && (
        <div className="grid grid-cols-1 gap-2">
          <Field kind="many" label="Doğrusu" value={typed} onChange={setTyped} max={500} />
          <div className="flex justify-end gap-2">
            <Button size="S" label="Vazgeç" onPress={() => setTyped(null)} />
            <Button size="S" label="Düzeltmeyi kullan" closed={!ready} onPress={save} />
          </div>
        </div>
      )}
    </div>
  );
}
