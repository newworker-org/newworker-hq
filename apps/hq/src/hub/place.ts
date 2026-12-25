// Whose door the hub is opened through. The pages, the windows and the look are the same on both sides; what differs is
// here: the addresses, what is asked, and the shapes of the answers. It is set once, by the page that starts the app
// (as setApiRoot is), so nothing of our side is written into the customer's files.

import {
  type HubFrame,
  type HubHome,
  type HubMeeting,
  type HubMeetings,
  type HubPeople,
  type HubPlan,
  type HubStage,
  hubFrame,
  hubHome,
  hubMeeting,
  hubMeetings,
  hubPeople,
  hubPlan,
  hubStage,
} from "@hq/contracts";
import type { z } from "zod";

export type Place = {
  side: "theirs" | "ours";
  /** Every address of the app stands under it. */
  base: string;
  /** The main page under `base`, "" where it is the base itself. */
  home: string;
  /** The hub's calls, under the root of the service's calls (setApiRoot). */
  api: string;
  /** Files are opened by the browser, so their address is whole. */
  files: string;
  /** Where one signs in. */
  door: string;
  /** On our side an answer holds what only we see beside the customer's own. */
  shapes: {
    frame: z.ZodType<HubFrame>;
    home: z.ZodType<HubHome>;
    plan: z.ZodType<HubPlan>;
    stage: z.ZodType<HubStage>;
    people: z.ZodType<HubPeople>;
    meetings: z.ZodType<HubMeetings>;
    meeting: z.ZodType<HubMeeting>;
  };
};

/** The customer's door. */
export const THEIRS: Place = {
  side: "theirs",
  base: "/c",
  home: "/is-birligi",
  api: "/hub",
  files: "/api/c/hub/files/",
  door: "/c/giris",
  shapes: {
    frame: hubFrame,
    home: hubHome,
    plan: hubPlan,
    stage: hubStage,
    people: hubPeople,
    meetings: hubMeetings,
    meeting: hubMeeting,
  },
};

let now = THEIRS;
export const setPlace = (place: Place) => {
  now = place;
};
export const place = () => now;
/** What only a person of the customer can do (to answer, to ask, to send) is shown to us and cannot be pressed. */
export const isOurs = () => now.side === "ours";

/** A page of the hub: pageAt("plan"), and pageAt() the main one. */
export const pageAt = (name = "") => `${now.home}${name && `/${name}`}` || "/";
