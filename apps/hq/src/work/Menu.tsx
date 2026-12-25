// The menu of the workspace: what every team shares, the teams, the five products, and what is managed. It names no team
// by itself: teams and products come from the service, so a second team stands here without a new line of code.

import type { WorkFrame, WorkProduct } from "@hq/contracts";
import {
  ChartNoAxesColumn,
  Inbox,
  LayoutGrid,
  ListTree,
  type LucideIcon,
  NotebookText,
  Plug,
  Plus,
  Settings,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { ProductMark, ProductName } from "../hub/ProductName.js";
import { at, L, usePath } from "./go.js";
import { Word } from "./kit/Say.js";
import { W } from "./words.js";

function Sign({ of: Glyph }: { of: LucideIcon }) {
  return (
    <Glyph
      aria-hidden="true"
      size={16}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="flex-none text-grey-5"
    />
  );
}

function Line({
  to,
  here,
  children,
  onGo,
}: {
  to: string;
  here: boolean;
  children: ReactNode;
  onGo?: () => void;
}) {
  return (
    <L
      to={to}
      here={here}
      onGo={onGo}
      className={`flex h-8.5 items-center gap-3 px-3 -outline-offset-2 max-rail:h-11 ${here ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2 hov:text-paper"}`}
    >
      {children}
    </L>
  );
}

function Group({ name, children }: { name?: string; children: ReactNode }) {
  return (
    <div className="grid px-2">
      {name && <h2 className="lbl-plain px-3 pb-1.5 font-normal text-grey-5">{name}</h2>}
      {children}
    </div>
  );
}

/** A product that is not at work here stands in grey: it is there, and it is not on. */
function Product({ product, active }: { product: WorkProduct; active: boolean }) {
  return active ? (
    <ProductName product={product} />
  ) : (
    <span lang="en" className="inline-flex items-center gap-1.5 text-grey-5">
      <ProductMark product={product} className="size-[.9em]" off />
      {product}
    </span>
  );
}

export function Menu({ frame, onGo }: { frame: WorkFrame; onGo?: () => void }) {
  const path = usePath();
  const under = (to: string) => path === to || path.startsWith(`${to}/`);
  return (
    <nav aria-label={W.menu} className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto py-4">
      <Group>
        <Line to={at.home} here={path === "/"} onGo={onGo}>
          <Sign of={LayoutGrid} />
          {W.pages.home}
        </Line>
        <Line to={at.approvals()} here={under("/onaylar")} onGo={onGo}>
          <Sign of={Inbox} />
          <span className="flex-1">{W.pages.approvals}</span>
          {frame.waits > 0 && <Word tone="waits">{frame.waits}</Word>}
        </Line>
        <Line to={at.memory} here={under(at.memory)} onGo={onGo}>
          <Sign of={NotebookText} />
          {W.pages.memory}
        </Line>
        <Line to={at.log} here={under(at.log)} onGo={onGo}>
          <Sign of={ListTree} />
          {W.pages.log}
        </Line>
      </Group>
      <Group name={W.teams}>
        {frame.teams.map((team) => (
          <Line key={team.key} to={at.team(team.key)} here={under(at.team(team.key))} onGo={onGo}>
            <ProductMark product={team.product} className="size-4" />
            <span className="min-w-0 flex-1 truncate">{team.name}</span>
            {team.running > 0 && (
              <span
                data-product={team.product}
                title={W.running(team.running)}
                className="num flex-none text-(--p-word)"
              >
                {team.running}
                <span className="sr-only"> {W.runs}</span>
              </span>
            )}
          </Line>
        ))}
        <Line to={at.catalogue} here={under(at.catalogue)} onGo={onGo}>
          <Sign of={Plus} />
          {W.pages.catalogue}
        </Line>
      </Group>
      <Group name={W.system}>
        {frame.products.map(({ key, active }) => (
          <Line key={key} to={at.system(key)} here={under(at.system(key))} onGo={onGo}>
            <span className="flex-1">
              <Product product={key} active={active} />
            </span>
            {active && <span className="num text-grey-5">{W.active}</span>}
          </Line>
        ))}
      </Group>
      <div className="mt-auto">
        <Group name={W.manage}>
          {(
            [
              [at.usage, W.pages.usage, ChartNoAxesColumn],
              [at.people, W.pages.people, Users],
              [at.connections, W.pages.connections, Plug],
              [at.settings, W.pages.settings, Settings],
            ] as const
          ).map(([to, name, sign]) => (
            <Line key={to} to={to} here={under(to)} onGo={onGo}>
              <Sign of={sign} />
              {name}
            </Line>
          ))}
        </Group>
      </div>
    </nav>
  );
}
