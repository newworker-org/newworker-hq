// Everything our side adds to the customer's pages, in one place (../tools.ts).

import { useHere } from "../nav.js";
import type { HubTools } from "../tools.js";
import { useInside, useShown } from "../Windows.js";
import { homeOver, planOver, stageOverWhole } from "./drafts.js";
import { Edit } from "./Edit.js";
import { Mark } from "./Mark.js";
import { useMeetingWindow } from "./meetings.js";
import { StageNotes } from "./Notes.js";
import { useOtherWindow } from "./OtherWindows.js";
import { Actions, Aside, headline, Lead } from "./OursHome.js";
import { Deliveries, Stages, Tests } from "./Rows.js";
import { StageFoot, useStageWindow } from "./StageWindows.js";
import { useSetupWindow } from "./setup.js";
import { useWaitingWindow, Waiting } from "./Waiting.js";

/** The one window: ours where one of us has made it, else the customer's own. */
function Windows() {
  const { win, ac, steps } = useHere();
  const theirs = useInside(win, ac, steps);
  const ours = win?.kind === "ours" ? win : null;
  const stage = useStageWindow(ours?.name ?? null, ours?.about ?? null);
  const other = useOtherWindow(ours?.name ?? null, ours?.about ?? null);
  const waiting = useWaitingWindow(ours?.name ?? null);
  const meeting = useMeetingWindow(win, ac);
  const setup = useSetupWindow(win, ac);
  useShown(meeting ?? setup ?? stage ?? waiting ?? other ?? theirs);
  return null;
}

export const TOOLS: HubTools = {
  over: { home: homeOver, plan: planOver, stage: stageOverWhole },
  headline,
  Actions,
  Lead,
  Aside,
  Edit,
  Mark,
  Stages,
  Deliveries,
  Tests,
  StageFoot,
  StageNotes,
  Waiting,
  Windows,
};
