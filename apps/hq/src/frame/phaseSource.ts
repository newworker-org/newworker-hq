// What the Brain window's Yol can read and write: a PhaseSource. The app's source is usePhaseSource:
// the service's GET phase, POST phase/ticks and POST phase/move (docs/contracts/api.md, "Phases").
// While the phase read has not arrived or has failed it has no `tick` and no `move`, and Yol is not
// drawn (a control that does nothing is never drawn).

import type { BrainCard, Phase } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { phaseQuery } from "../api/queries.js";
import { trDay } from "../ui/dates.js";
import type { GateItem, Tick, Ticks } from "./phases.js";

export type PhaseSource = {
  ticks: Ticks;
  /** Hand tick on or off. Absent while the phase has not been read (then nothing of the panel is drawn). */
  tick?: (item: GateItem, on: boolean) => void | Promise<void>;
  /** The move, with the items it leaves open. Absent while the phase has not been read (then nothing of the panel is drawn). */
  move?: (to: Phase, skipped: GateItem[]) => void | Promise<void>;
};

const NONE: PhaseSource = { ticks: {} };

/**
 * The app's source of ticks and moves, from the service. While the phase read has not arrived or has
 * failed it has no `tick` and no `move`, so the bar shows only the squares and the name. A write that
 * fails changes nothing on screen: the box shows what the service says after the read is asked again.
 */
export function usePhaseSource(brain: BrainCard): PhaseSource {
  const queries = useQueryClient();
  const read = useQuery({ ...phaseQuery(brain.slug), enabled: brain.phase !== null });
  const items = read.data?.items;
  if (items === undefined) return NONE;
  const ticks: Record<string, Tick> = {};
  for (const item of items) {
    if (item.tick === null) continue;
    ticks[item.id] = {
      by: item.tick.by ? "hand" : "system",
      note: item.tick.by
        ? `elle · ${item.tick.by.name} · ${trDay(item.tick.at)}`
        : `sistem · ${trDay(item.tick.at)}`,
    };
  }
  const refetch = () => queries.invalidateQueries({ queryKey: phaseQuery(brain.slug).queryKey });
  return {
    ticks,
    tick: async (item, on) => {
      try {
        await api.tick(brain.slug, { item: item.id, on });
      } catch {
        // The box shows what the service says after the read below.
      }
      await refetch();
    },
    move: async (to) => {
      try {
        await api.move(brain.slug, { to });
      } catch {
        // The phase shown is the one the service answers with, below.
      }
      await queries.invalidateQueries({ queryKey: ["brains"] });
    },
  };
}
