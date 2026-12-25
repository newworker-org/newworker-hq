// What our side adds to the customer's pages. On the customer's side there is none of it: the pages ask for the tools and
// get null, and the code of them is not even loaded (ours/). We get null too while we look with the customer's eyes.

import type { HubHome, HubPlan, HubProduct, HubStage, HubStageShort } from "@hq/contracts";
import { type ComponentType, createContext, type ReactNode, useContext } from "react";

type PlanProduct = HubPlan["products"][number];
type PlanStage = PlanProduct["stages"][number];

/** A word of the page that one of us can change where it stands. */
export type Editable =
  | { of: "stage"; row: HubStageShort; field: "name" | "state" | "day" | "approver" | "ready" }
  | { of: "delivery"; row: HubStage["deliveries"][number]; field: "name" | "line" | "state" }
  | { of: "test"; row: HubStage["tests"][number]; field: "sentence" | "limit" };

export type HubTools = {
  /** What is read, with the changes that are not published laid over it. */
  over: {
    home: (home: HubHome) => HubHome;
    plan: (plan: HubPlan) => HubPlan;
    stage: (stage: HubStage) => HubStage;
  };
  /** The main page: its sentence, its buttons, what stands first in its left column and last in its right one. */
  headline: (home: HubHome) => string;
  Actions: ComponentType;
  Lead: ComponentType<{ home: HubHome }>;
  Aside: ComponentType<{ home: HubHome }>;
  Edit: ComponentType<{ what: Editable; children: ReactNode }>;
  /** A mark on the line of time that can be moved to another day. `perDay`: how wide a day is. */
  Mark: ComponentType<{
    stage: HubStageShort;
    day: string;
    at: string;
    perDay: number;
    onMove: (day: string | null) => void;
    children: ReactNode;
  }>;
  /** The rows of a product in the plan: their order, a new one, and what else can be done with one. */
  Stages: ComponentType<{
    product: HubProduct;
    shown: PlanStage[];
    className: string;
    row: (stage: PlanStage) => ReactNode;
  }>;
  /** In the window of a stage: what is handed over, the tests, what we can do, and our notes under all of it. */
  Deliveries: ComponentType<{ stage: HubStage }>;
  Tests: ComponentType<{ stage: HubStage }>;
  StageFoot: ComponentType<{ stage: HubStage }>;
  StageNotes: ComponentType<{ no: number }>;
  /** The bar at the foot of every page: what is not published. */
  Waiting: ComponentType;
  /** The one window, with ours among them. */
  Windows: ComponentType;
};

export const Tools = createContext<HubTools | null>(null);
export const useTools = () => useContext(Tools);

/** A word as it stands. For one of us it can be pressed and changed. */
export function Edit({ what, children }: { what: Editable; children: ReactNode }) {
  const tools = useTools();
  return tools ? <tools.Edit what={what}>{children}</tools.Edit> : children;
}
