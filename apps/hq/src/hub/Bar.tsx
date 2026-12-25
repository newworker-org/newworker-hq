// The one bar over both sides, 48 px: the company's mark and name, the switch "İş birliğimiz | Panel", the person.
// It is the same part on both, so the switch stays where it is when one switches, and so does its colour (look.ts).
// The Panel adds its own things between the switch and the person (`children`): search, the running work, the bell.
// The hub adds nothing there.

import type { ReactNode } from "react";
import type { Side } from "../door/paths.js";
import { look, press } from "../ui/parts/state.js";
import { BAR_LOOK } from "./look.js";
import { CompanyMark, type Person } from "./People.js";
import { PersonMenu } from "./PersonMenu.js";
import { W } from "./words.js";

export type { Side };
export type SideLink = { side: Side; href: string; waiting: number };

export function Bar({
  company,
  person,
  at,
  sides,
  onSide,
  onSignOut,
  children,
  before,
}: {
  company: { name: string; mark: string | null };
  person: Person;
  at: Side;
  /** The sides this person may open, in the order they stand. One side only: no switch. */
  sides: SideLink[];
  onSide: (side: Side) => void;
  onSignOut: () => Promise<void>;
  children?: ReactNode;
  /** Before the company, on our side: the way back to all of them. */
  before?: ReactNode;
}) {
  return (
    <header
      data-look={BAR_LOOK}
      data-hub-bar=""
      className="relative z-30 flex h-12 flex-none items-center gap-2 border-b border-grey-2 bg-night pr-3.5 text-paper max-rail:gap-1.5 max-rail:pr-3"
    >
      {before}
      <div className="flex min-w-0 items-center gap-2.5 px-4.5 text-lead font-medium rail:w-57 rail:flex-none max-rail:pr-1 max-rail:pl-3">
        <CompanyMark mark={company.mark} name={company.name} />
        <span className="truncate max-rail:sr-only">{company.name}</span>
      </div>
      {sides.length > 1 && (
        <nav aria-label={W.sides} className="flex flex-none border border-grey-3">
          {sides.map((one) => {
            const on = one.side === at;
            return (
              <a
                key={one.side}
                href={one.href}
                aria-current={on ? "page" : undefined}
                onPointerDown={press.onPointerDown}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                  event.preventDefault();
                  if (!on) onSide(one.side);
                }}
                className={`lbl-plain flex h-7.5 items-center gap-2 px-3 ${on ? "bg-paper text-night" : "text-grey-5 hov:bg-grey-2 hov:text-paper prs:bg-grey-3"} ${look.motion} ${look.focus}`}
              >
                {W.side[one.side]}
                {!on && one.waiting > 0 && <Waiting n={one.waiting} />}
              </a>
            );
          })}
        </nav>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <PersonMenu person={person} onSignOut={onSignOut} />
    </header>
  );
}

/** How many things wait for the person: yellow, with its word for who hears the page. */
export function Waiting({ n }: { n: number }) {
  return (
    <span
      data-waiting=""
      className="num grid h-4.5 min-w-4.5 place-items-center bg-yellow px-1 font-medium text-(--nw-on-yellow)"
    >
      {n}
      <span className="sr-only"> {W.waits}</span>
    </span>
  );
}
