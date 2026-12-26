// The bar on our side: the same bar with the customer's name, our mark, the way back to all customers, and the press that
// shows the pages as the customer sees them.

import type { HubFrame } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Eye } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../../api/client.js";
import { Button } from "../../ui/parts/Button.js";
import { look, press } from "../../ui/parts/state.js";
import { Bar } from "../Bar.js";
import { useNarrow } from "../narrow.js";
import { leave } from "../TheirBar.js";
import { theirEyes, useTheirEyes } from "./eyes.js";
import { ALL } from "./place.js";
import { O } from "./words.js";

export function OursBar({ frame, menu }: { frame: HubFrame; menu: ReactNode }) {
  const queries = useQueryClient();
  const narrow = useNarrow();
  const eyes = useTheirEyes();
  const see = { label: O.theirEyes, pressed: eyes, onPress: () => theirEyes.set(!eyes) };
  return (
    <Bar
      company={frame.company}
      person={frame.me}
      at="hub"
      sides={[]}
      onSide={() => {}}
      onSignOut={() => leave(queries, api.signOut)}
      before={
        <>
          {/* A whole load: nothing of this customer is left when another one opens. */}
          <a
            href={ALL}
            aria-label={O.toAll}
            onPointerDown={press.onPointerDown}
            className={`lbl-plain flex h-full flex-none items-center gap-1.5 border-r border-grey-2 px-3.5 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus}`}
          >
            <ChevronLeft aria-hidden="true" size={16} strokeWidth={2} />
            <span className="max-rail:hidden">{O.all}</span>
          </a>
          {menu}
        </>
      }
    >
      <span className="lbl-plain flex-none bg-paper px-2 py-0.5 whitespace-nowrap text-night">
        {O.side}
      </span>
      <span className="ml-auto flex">
        {narrow ? <Button kind="icon" glyph={Eye} {...see} /> : <Button {...see} />}
      </span>
    </Bar>
  );
}
