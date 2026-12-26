// The bar of a customer's person, the same part on both sides: over the hub (Frame.tsx) and over the Panel
// (door/PanelTop.tsx). The switch leaves each side where it was, for this visit: the address is kept under the person,
// with what they typed (kept.ts), and goes with it.

import type { HubFrame } from "@hq/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { signOut } from "../door/api.js";
import { FIRST, sideOf } from "../door/paths.js";
import { windows } from "../ui/parts/Window.js";
import { frameQuery } from "../work/api.js";
import { Logo } from "../work/kit/Face.js";
import { Bar, type Side } from "./Bar.js";
import { forgetTyped, keep, typed } from "./kept.js";
import { markLeft } from "./left.js";
import { outside } from "./nav.js";
import { place } from "./place.js";
import { outbox } from "./sending.js";

/** The order of the switch, the same on both sides. */
const SIDES: Side[] = ["work", "hub", "panel"];
const key = (person: string, side: Side) => `${person}.at.${side}`;

/** Signs out, and leaves nothing of this person in the browser. Where the service did not answer, nothing changes. */
export async function leave(queries: QueryClient, end: () => Promise<unknown> = signOut) {
  await end();
  markLeft(queries);
  outbox.clear();
  forgetTyped();
  windows.reset();
  queries.clear();
  // A browser may keep the left page whole and show it again on "back": then it is read anew, and says who is signed in.
  window.addEventListener("pageshow", (event) => event.persisted && window.location.reload());
  outside.go(place().door);
}

export function TheirBar({
  frame: { company, me, sides },
  at,
  address,
  before,
  children,
}: {
  frame: HubFrame;
  at: Side;
  /** The whole address of the page under the bar: where the switch comes back to. */
  address: string;
  /** The button of the menu on a phone. */
  before?: ReactNode;
  children?: ReactNode;
}) {
  const { history } = useRouter();
  const queries = useQueryClient();
  useEffect(() => keep(key(me.id, at), address), [me.id, at, address]);
  // One company, one logo, and one count on the switch: whoever has the workspace reads both from its frame.
  const work = useQuery({ ...frameQuery, enabled: sides.work !== null }).data;
  const goal = (side: Side) => {
    const last = typed(key(me.id, side));
    return last.startsWith("/c/") && sideOf(last) === side ? last : FIRST[side];
  };
  return (
    <Bar
      company={company}
      logo={
        work?.workspace.logo ? (
          <Logo face={{ name: company.name, logo: work.workspace.logo }} />
        ) : undefined
      }
      person={me}
      at={at}
      sides={SIDES.flatMap((side) => {
        const open = sides[side];
        return open
          ? [
              {
                side,
                href: history.createHref(goal(side)),
                waiting: side === "work" ? (work?.waits ?? 0) : open.waits,
              },
            ]
          : [];
      })}
      onSide={(side) => history.push(goal(side))}
      onSignOut={() => leave(queries)}
      before={before}
    >
      {children}
    </Bar>
  );
}
