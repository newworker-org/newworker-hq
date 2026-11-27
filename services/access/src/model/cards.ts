// A worker's card, as far as money goes: its own cap and whether its messages are kept.
// The whole card is described in docs/contracts/worker.md. Only these parts are read here; the
// worker loop (a later task) reads the rest. Pure: the file is read by the platform.

import { z } from "zod";
import type { Cards, WorkerCard } from "../platform/types.js";

/** A worker's name: small letters, digits and dashes. Also a file name, so nothing else. */
export const WORKER_NAME = /^[a-z][a-z0-9-]{0,47}$/;

const money = z.union([z.number().nonnegative().finite(), z.string().regex(/^\d+(\.\d+)?$/)]);

const cardShape = z.object({
  worker: z.string().regex(WORKER_NAME),
  budget: z.object({ usd: money.optional() }).optional(),
  keep_messages: z.boolean().optional(),
});

/** A plain decimal text for a number from YAML, without an exponent. */
function plain(value: number | string): string {
  if (typeof value === "string") return value;
  // A number in YAML like 0.05 prints as "0.05". A very small or large one would print with an
  // exponent: refused, so a cap is never misread.
  const text = String(value);
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`the card's budget ${text} is not plain`);
  return text;
}

/**
 * The card for "worker" from what its file holds. Throws when the file is not a card for this
 * worker: a broken card is a fault to fix, never "no cap".
 */
export function readCard(worker: string, parsed: unknown): WorkerCard {
  const card = cardShape.safeParse(parsed);
  if (!card.success) throw new Error(`the card of ${worker} is not a card: ${card.error.message}`);
  if (card.data.worker !== worker) {
    throw new Error(`the card for ${worker} says it is "${card.data.worker}"`);
  }
  const usd = card.data.budget?.usd;
  return {
    worker,
    version: 1,
    budgetUsd: usd === undefined ? null : plain(usd),
    keepMessages: card.data.keep_messages ?? false,
  };
}

/** No cards at all: every worker has no cap of its own and keeps no messages. */
export const noCards: Cards = { get: async () => null };
