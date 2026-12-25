// Meetings on our side. A file of its own, so that whoever builds them changes no file another one works in.
//
//   MEETING_PAGES       pages of ours that take the place of the customer's, by their key (../Frame.tsx, NAMES)
//   useMeetingWindow    windows of ours: { kind: "ours", name } of an address "?ac=biz-<name>.<about>", or another inside
//                       for a window the customer has too. Null: the customer's own is shown.
//   MeetingActions      buttons beside the heading of the main page

import type { ReactNode } from "react";
import type { HubWindow } from "../address.js";
import type { PageKey } from "../Frame.js";
import type { Inside } from "../Windows.js";

export const MEETING_PAGES: Partial<Record<PageKey, () => ReactNode>> = {};

export function useMeetingWindow(_win: HubWindow | null, _ac: string | undefined): Inside | null {
  return null;
}

export function MeetingActions(): ReactNode {
  return null;
}
