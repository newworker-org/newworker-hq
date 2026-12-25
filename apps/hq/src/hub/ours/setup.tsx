// New customers, templates, people and settings. A file of its own, as meetings.tsx is.
//
//   SETUP_DESKS         pages beside all customers: "yeni" is /musteriler/yeni. No customer may have such a short name.
//   SETUP_PAGES         pages of one customer's hub that take the place of the customer's, by their key
//   useSetupWindow      windows of ours over a customer's hub, as useMeetingWindow

import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import type { HubWindow } from "../address.js";
import type { PageKey } from "../Frame.js";
import type { Inside } from "../Windows.js";
import { ALL } from "./place.js";
import { Templates } from "./setup/Templates.js";
import { S } from "./setup/words.js";

export const SETUP_DESKS: Partial<Record<string, () => ReactNode>> = {
  sablonlar: Templates,
};

/** The ways to them, for the page of all customers. */
export const SetupLinks = () => <Button label={S.templates} href={`${ALL}/sablonlar`} />;

export const SETUP_PAGES: Partial<Record<PageKey, () => ReactNode>> = {};

export function useSetupWindow(_win: HubWindow | null, _ac: string | undefined): Inside | null {
  return null;
}
