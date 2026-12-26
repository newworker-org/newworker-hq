// The menu of the workspace: what every team shares, the teams, the five products, and what is managed. It names no team
// by itself: teams and products come from the service, so a second team stands here without a new line of code.

import type { WorkFrame, WorkProduct } from "@hq/contracts";
import {
  ChartNoAxesColumn,
  Inbox,
  LayoutGrid,
  ListTree,
  NotebookText,
  Plug,
  Plus,
  Settings,
  Users,
} from "lucide-react";
import { ProductMark, ProductName } from "../hub/ProductName.js";
import { at, usePath } from "./go.js";
import { MenuGroup, MenuLine, Sign } from "./kit/Menu.js";
import { Word } from "./kit/Say.js";
import { W } from "./words.js";

/** A product this company does not have stands in grey: it is there, and it is not on. */
export function Product({ product, here }: { product: WorkProduct; here: boolean }) {
  return here ? (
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
      <MenuGroup>
        <MenuLine to={at.home} here={path === "/"} onGo={onGo}>
          <Sign of={LayoutGrid} />
          {W.pages.home}
        </MenuLine>
        <MenuLine to={at.approvals()} here={under("/onaylar")} onGo={onGo}>
          <Sign of={Inbox} />
          <span className="flex-1">{W.pages.approvals}</span>
          {frame.waits > 0 && <Word tone="waits">{frame.waits}</Word>}
        </MenuLine>
        <MenuLine to={at.memory} here={under(at.memory)} onGo={onGo}>
          <Sign of={NotebookText} />
          {W.pages.memory}
        </MenuLine>
        <MenuLine to={at.log} here={under(at.log)} onGo={onGo}>
          <Sign of={ListTree} />
          {W.pages.log}
        </MenuLine>
      </MenuGroup>
      <MenuGroup name={W.teams}>
        {frame.teams.map((team) => (
          <MenuLine
            key={team.key}
            to={at.team(team.key)}
            here={under(at.team(team.key))}
            onGo={onGo}
          >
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
          </MenuLine>
        ))}
        <MenuLine to={at.catalogue} here={under(at.catalogue)} onGo={onGo}>
          <Sign of={Plus} />
          {W.pages.catalogue}
        </MenuLine>
      </MenuGroup>
      <MenuGroup name={W.system}>
        {frame.products.map(({ key, state }) => (
          <MenuLine key={key} to={at.system(key)} here={under(at.system(key))} onGo={onGo}>
            <span className="flex-1">
              <Product product={key} here={state !== "none"} />
            </span>
            {W.product[state] && <span className="num text-grey-5">{W.product[state]}</span>}
          </MenuLine>
        ))}
      </MenuGroup>
      <div className="mt-auto">
        <MenuGroup name={W.manage}>
          {(
            [
              [at.usage, W.pages.usage, ChartNoAxesColumn],
              [at.people, W.pages.people, Users],
              [at.connections, W.pages.connections, Plug],
              [at.settings, W.pages.settings, Settings],
            ] as const
          ).map(([to, name, sign]) => (
            <MenuLine key={to} to={to} here={under(to)} onGo={onGo}>
              <Sign of={sign} />
              {name}
            </MenuLine>
          ))}
        </MenuGroup>
      </div>
    </nav>
  );
}
