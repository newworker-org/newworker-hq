// What our side adds to the customer's pages. On the customer's side there is none of it: the pages ask for the tools and
// get null, and the code of them is not even loaded (ours/). We get null too while we look with the customer's eyes.

import type { HubHome } from "@hq/contracts";
import { type ComponentType, createContext, useContext } from "react";

export type HubTools = {
  /** The main page: its sentence, its buttons, and what stands first in its left column. */
  headline: (home: HubHome) => string;
  Actions: ComponentType;
  Lead: ComponentType<{ home: HubHome }>;
  /** In the window of a stage, under everything the customer reads. */
  StageNotes: ComponentType<{ no: number }>;
  /** The one window, with ours among them. */
  Windows: ComponentType;
};

export const Tools = createContext<HubTools | null>(null);
export const useTools = () => useContext(Tools);
