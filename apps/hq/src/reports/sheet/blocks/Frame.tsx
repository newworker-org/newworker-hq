// What every block shares: its title is its finding (a line with chips), and under it one small line
// that says which kind of block it is.

import type { ReactNode } from "react";
import { Cite } from "../Chips.js";
import type { Line } from "../types.js";

export function BlockFrame({
  title,
  what,
  children,
}: {
  title: Line;
  what: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 border-t border-r border-grey-2 px-6 pt-5 pb-6">
      <h3 className="text-lead font-medium leading-snug">
        <Cite text={title.text} claims={title.claims} />
      </h3>
      <p className="num mt-1 mb-5 text-grey-5">{what}</p>
      {children}
    </section>
  );
}
