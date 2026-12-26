// The gates in the first set-up: what is looked at, in sentences, and two choices, when to ask and how much to spend.
// Everything else has a good start value and waits under "Ayrıntı".

import type { WorkPatch } from "@hq/contracts";
import { useState } from "react";
import { Choice } from "../../ui/parts/Choice.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Gates, saysOf } from "./Gates.js";
import { Limits, RunLimit } from "./Limits.js";
import type { Gate } from "./patch.js";
import { useSetup } from "./Setup.js";

const OFTEN = [
  { key: "own", name: "Yalnız gerekince" },
  { key: "each", name: "Her kapıda" },
] as const;
/** A gate that may ask even when its condition holds. */
const mayAsk = (gate: Gate) => !gate.locked && gate.mayPass.includes("ask");

export function FirstGates() {
  const { base, now, set, edit } = useSetup();
  const [open, setOpen] = useState(false);
  const every = now.gates.filter(mayAsk).every((gate) => gate.onPass === "ask");
  const asks = base.gates
    .filter((gate) => gate.onPass === "ask")
    .map((gate) => gate.name)
    .join(", ");
  const often = (key: "own" | "each") => {
    const gates: NonNullable<WorkPatch["gates"]> = {};
    for (const gate of base.gates.filter(mayAsk))
      gates[gate.key] = {
        onPass: key === "each" ? "ask" : gate.onPass,
        ...(key === "each" && !gate.approver ? { approver: "decider" as const } : {}),
      };
    set({ gates });
  };
  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <p className="max-w-[64ch] text-grey-6">
          Ekip her aşamadan sonra bir kapıda durur ve şunlara bakar. Koşul tutmazsa ilerlemez.
        </p>
        <ul className="grid border-t border-grey-2">
          {now.gates.map((gate) => (
            <li
              key={gate.key}
              className="grid grid-cols-[128px_minmax(0,1fr)] gap-x-4 border-b border-grey-2 py-2 max-rail:grid-cols-1"
            >
              <span className="font-medium text-paper">{gate.name}</span>
              <span className="text-grey-6">{saysOf(gate, base)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-2">
        <Choice
          label="Size ne zaman soralım?"
          showLabel
          shape="strip"
          options={[...OFTEN]}
          value={every ? "each" : "own"}
          closed={!edit}
          onChange={often}
        />
        <p className="text-grey-5">
          {every
            ? "Her kapıda durur, siz devam deyince ilerler."
            : `Koşul tutunca kendisi ilerler.${asks ? ` Şurada yine size sorar: ${asks}.` : ""}`}
        </p>
      </div>
      <RunLimit />
      <div className="border-t border-grey-2">
        <Fold
          name="Ayrıntı"
          line="Her kapının sayıları, tutmazsa ne olacağı ve aylık sınır"
          open={open}
          onOpen={setOpen}
        >
          <div className="grid gap-6">
            <div className="[&>[data-edge]]:mb-0">
              <Gates />
            </div>
            <Limits />
          </div>
        </Fold>
      </div>
    </div>
  );
}
