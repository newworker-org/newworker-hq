// The gates a case went through: each with a tick or a cross and what was measured there.

import type { WorkGateResult } from "@hq/contracts";
import { Glyph } from "../kit/Say.js";

const SIGN = {
  passed: { name: "yes", tone: "good", word: "Geçti" },
  stopped: { name: "no", tone: "bad", word: "Geçemedi" },
  asks: { name: "dash", tone: "waits", word: "Size soruyor" },
  skipped: { name: "dash", tone: "quiet", word: "Atlandı" },
  ahead: { name: "dash", tone: "quiet", word: "Sırada" },
} as const;

export function Gates({ gates }: { gates: WorkGateResult[] }) {
  return (
    <ul className="grid gap-2.5">
      {gates.map((gate) => {
        const sign = SIGN[gate.state];
        return (
          <li key={gate.key} className="grid grid-cols-[14px_96px_1fr] items-baseline gap-2.5">
            <span className="relative top-0.5">
              <Glyph name={sign.name} tone={sign.tone} />
              <span className="sr-only">{sign.word}</span>
            </span>
            <span className="truncate text-paper">{gate.name}</span>
            <span className="text-grey-5">{gate.line}</span>
          </li>
        );
      })}
    </ul>
  );
}
