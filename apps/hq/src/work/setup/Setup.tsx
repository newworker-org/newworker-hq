// What every section is handed: the settings as they stand, the changes, and one way to change them. A start hands it one
// order's settings, the configuration the team's.

import type { WorkPatch, WorkSettings } from "@hq/contracts";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { applied, change } from "./patch.js";

export type Setup = {
  /** As published: the default. */
  base: WorkSettings;
  /** With the changes. */
  now: WorkSettings;
  patch: WorkPatch;
  /** Lays one more change over the others. */
  set: (by: WorkPatch) => void;
  /** Puts these changes in place of all. */
  put: (patch: WorkPatch) => void;
  /** False: this person reads. */
  edit: boolean;
  /** For one start: the month and the lists of the company are not changed here. */
  once: boolean;
  /** What the team calls a case: "Marka", "Markalar". */
  words: { case: string; cases: string };
};
const Room = createContext<Setup | null>(null);

export function useSetup(): Setup {
  const setup = useContext(Room);
  if (!setup) throw new Error("useSetup stands outside a setup");
  return setup;
}

export function SetupRoom({
  base,
  patch,
  put,
  edit,
  once,
  words,
  children,
}: Pick<Setup, "base" | "patch" | "put" | "edit" | "once" | "words"> & { children: ReactNode }) {
  const setup = useMemo(
    () => ({
      ...{ base, patch, put, edit, once, words },
      now: applied(base, patch),
      set: (by: WorkPatch) => put(change(base, patch, by)),
    }),
    [base, patch, put, edit, once, words],
  );
  return <Room value={setup}>{children}</Room>;
}

/** A quiet line of explanation: only where a rule cannot be seen from the rows. */
export const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-grey-5">{children}</p>
);
