// The top of the Panel for a person who has both sides: the bar of the hub, and their Brain's places as tabs under it,
// where the hub has its pages. It comes with the hub's look (hub.css), so it is loaded only for such a person.

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";
import { RailButton } from "../ask/Rail.js";
import { frameQuery } from "../hub/api.js";
import { useLook } from "../hub/look.js";
import { SideTabs } from "../hub/SideTabs.js";
import { TheirBar } from "../hub/TheirBar.js";
import { Button } from "../ui/parts/Button.js";
import type { TabItem } from "../ui/parts/Tabs.js";
import { W } from "./words.js";
import "../hub/hub.css";

export type Top = {
  address: string;
  tabs: TabItem[];
  active: string;
  go: (href: string) => void;
  /** The Sahip's own page of invitations. Null for an Üye. */
  invite: { href: string; on: boolean } | null;
  /** On Sor: the list of earlier questions folds in and out. */
  asking: boolean;
};

/** `instead`: the Panel's own top, where the hub gives no answer. The Panel never waits for it. */
export default function PanelTop({
  address,
  tabs,
  active,
  go,
  invite,
  asking,
  instead,
}: Top & {
  instead: ReactNode;
}) {
  const { data: frame, error } = useQuery(frameQuery);
  const alone = error !== null || (frame !== undefined && !frame.sides.hub);
  useLook(alone ? null : "dark");
  // The other side is one press away: its pages are fetched while the person reads here.
  useEffect(() => void import("../hub/HubApp.js"), []);
  if (alone) return instead;
  return (
    <>
      {frame ? (
        <TheirBar frame={frame} at="panel" address={address}>
          {asking && <RailButton />}
          {invite && (
            <span className="ml-auto">
              <Button label={W.invite} pressed={invite.on} onPress={() => go(invite.href)} />
            </span>
          )}
        </TheirBar>
      ) : (
        <div className="h-12 flex-none border-b border-grey-2" />
      )}
      <SideTabs items={tabs} value={active} onChange={go} label={W.places} />
    </>
  );
}
