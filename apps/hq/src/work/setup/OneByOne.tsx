// What we read about the company, one line at a time: "Doğru", "Düzelt", "Yanlış". An answered one goes and the next
// comes; once none is left, all of them stand in a list where an answer can be changed.

import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Bar } from "../kit/Say.js";
import { Assumptions } from "./Assumptions.js";
import { useSetup } from "./Setup.js";

export function OneByOne({ onWaits }: { onWaits: (why: string | null) => void }) {
  const { base, now, set } = useSetup();
  const [typed, setTyped] = useState<string | null>(null);
  // The ones that had no answer when the step was opened: the count does not jump under the hand.
  const asked = useRef(
    base.assumptions.filter((one) => one.state === "guess").map((one) => one.key),
  ).current;
  const left = now.assumptions.filter((one) => asked.includes(one.key) && one.state === "guess");
  const one = left[0];
  const n = left.length;
  useEffect(() => {
    onWaits(n > 0 ? `${n} bilgi yanıtınızı bekliyor.` : null);
    return () => onWaits(null);
  }, [n, onWaits]);
  if (!one) return <Assumptions />;
  const answer = (state: "confirmed" | "rejected", says?: string) => {
    set({ assumptions: { [one.key]: { state, ...(says ? { says } : {}) } } });
    setTyped(null);
  };
  const ready = typed !== null && typed.trim().length > 2;
  return (
    <div className="grid max-w-[68ch] gap-5">
      <div className="grid gap-2">
        <span className="lbl-plain font-normal text-grey-5">
          {asked.length - n + 1} / {asked.length}
        </span>
        <Bar value={asked.length - n} of={asked.length} tone="plain" />
      </div>
      {typed === null ? (
        <p className="min-h-13 text-lead text-pretty text-paper" aria-live="polite">
          {one.says}
        </p>
      ) : (
        <Field kind="many" label="Doğrusu" value={typed} onChange={setTyped} max={500} />
      )}
      {typed === null ? (
        <div className="flex flex-wrap gap-2">
          <Button label="Doğru" onPress={() => answer("confirmed")} />
          <Button label="Düzelt" onPress={() => setTyped(one.says)} />
          <Button label="Yanlış" onPress={() => answer("rejected")} />
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            label="Düzeltmeyi kullan"
            closed={!ready}
            onPress={() => ready && answer("confirmed", typed.trim())}
          />
          <Button label="Vazgeç" onPress={() => setTyped(null)} />
        </div>
      )}
      {one.carries && <p className="text-grey-5">Etkilediği yer: {one.carries}</p>}
    </div>
  );
}
