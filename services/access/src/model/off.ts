// The model's door when there is no key (task A3A). Every call throws and sends nothing: the loop starts with this
// provider so the workers that call no model (the change-set applier, the matcher) still run, and a task of any other
// worker waits, untouched (src/work/loop.ts, waitNotes).

import type { ModelProvider } from "./provider.js";

export function offProvider(_reason: "model_down"): ModelProvider {
  const off = async (): Promise<never> => {
    throw new Error("no model key: the model is off");
  };
  return { countTokens: off, create: off };
}
