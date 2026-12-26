import type { HubRefusal } from "@hq/contracts";

/** It was not done, and nothing was written. `word` is what the contract calls the reason. */
export class HubRefused extends Error {
  constructor(readonly word: HubRefusal) {
    super(`refused: ${word}`);
  }
}
