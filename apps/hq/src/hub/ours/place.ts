// Our door to one customer's hub: /musteriler/<short> in HQ, over /api/customers/<short>/hub, with our own sign-in.

import {
  hubMeeting,
  hubMeetings,
  hubOursFrame,
  hubOursHome,
  hubOursPeople,
  hubOursPlan,
  hubOursStage,
} from "@hq/contracts";
import type { Place } from "../place.js";

export const ALL = "/musteriler";

export const oursPlace = (short: string): Place => ({
  side: "ours",
  base: `${ALL}/${short}`,
  home: "",
  api: `/customers/${short}/hub`,
  files: `/api/customers/${short}/hub/files/`,
  door: "/",
  shapes: {
    frame: hubOursFrame,
    home: hubOursHome,
    plan: hubOursPlan,
    stage: hubOursStage,
    people: hubOursPeople,
    meetings: hubMeetings,
    meeting: hubMeeting,
  },
});
