// Everything our side adds to the customer's pages, in one place (../tools.ts).

import { useHere } from "../nav.js";
import type { HubTools } from "../tools.js";
import { useInside, useShown } from "../Windows.js";
import { MeetingActions, useMeetingWindow } from "./meetings.js";
import { StageNotes } from "./Notes.js";
import { headline, Lead } from "./OursHome.js";
import { useSetupWindow } from "./setup.js";

/** The one window: ours where one of us has made it, else the customer's own. */
function Windows() {
  const { win, ac, steps } = useHere();
  const theirs = useInside(win, ac, steps);
  const meeting = useMeetingWindow(win, ac);
  const setup = useSetupWindow(win, ac);
  useShown(meeting ?? setup ?? theirs);
  return null;
}

export const TOOLS: HubTools = {
  headline,
  Actions: MeetingActions,
  Lead,
  StageNotes,
  Windows,
};
