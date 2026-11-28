// The real provider for the worker loop (pnpm work:run). Only files in src/model/ make it: the
// command line hands in the key and never holds the provider's own code.

import type { ModelProvider } from "../platform/types.js";
import { anthropicProvider } from "./anthropic.js";

export function realProvider(apiKey: string): ModelProvider {
  return anthropicProvider({ apiKey });
}
