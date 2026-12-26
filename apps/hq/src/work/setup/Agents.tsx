// Who does the work: every agent of the team with its stage; a press opens its tools, how capable a model it needs and
// the gates its work has to pass. To read.

import { useState } from "react";
import { Fold } from "../../ui/parts/Fold.js";
import { measureOf } from "./Gates.js";
import { Folds } from "./Lists.js";
import { useSetup } from "./Setup.js";

export function Agents() {
  const { now } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Folds>
      {now.agents.map((agent) => {
        const gates = now.gates.filter((gate) => gate.after === agent.stage);
        return (
          <Fold
            key={agent.key}
            name={
              <>
                <span className="text-paper">{agent.name}</span>
                <span className="ml-3 text-grey-5 max-rail:hidden">{agent.does}</span>
              </>
            }
            line={agent.stage}
            open={open === agent.key}
            onOpen={(next) => setOpen(next ? agent.key : null)}
          >
            <dl className="grid grid-cols-[112px_1fr] gap-x-4 gap-y-1.5">
              {/* Beside the name there is no room for it on a phone. */}
              <dt className="text-grey-5 rail:hidden">Ne yapar</dt>
              <dd className="text-grey-7 rail:hidden">{agent.does}</dd>
              <dt className="text-grey-5">Araçları</dt>
              <dd className="text-grey-7">{agent.tools.join(", ") || "Araç kullanmaz"}</dd>
              <dt className="text-grey-5">Modeli</dt>
              <dd className="text-grey-7">{agent.model}</dd>
              {gates.length > 0 && (
                <>
                  <dt className="text-grey-5">Sonraki kapı</dt>
                  <dd className="text-grey-7">
                    {gates.map((gate) => `${gate.name} (${measureOf(gate)})`).join(", ")}
                  </dd>
                </>
              )}
            </dl>
          </Fold>
        );
      })}
    </Folds>
  );
}
