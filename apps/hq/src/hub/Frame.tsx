// The frame of the customer's pages: the bar and the menu as in the workspace, the page, and over all of it the windows. Who the person is, their company and what they may open come from the service (HubFrame), which reads
// them from the sign-in, never from the address.

import type { HubFrame as HubFrameData } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Outlet, useRouterState } from "@tanstack/react-router";
import {
  CalendarDays,
  ChartNoAxesColumn,
  ChartNoAxesGantt,
  FileText,
  LayoutGrid,
  type LucideIcon,
  MessageSquare,
  Users,
} from "lucide-react";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { WindowLayer } from "../ui/parts/Window.js";
import { MenuButton, MenuGroup, MenuLine, Side, Sign } from "../work/kit/Menu.js";
import { Word } from "../work/kit/Say.js";
import { codeOf, frameQuery, sayFailure } from "./api.js";
import { useLeft } from "./left.js";
import { useDesk } from "./look.js";
import { pageAt, place } from "./place.js";
import { TheirBar } from "./TheirBar.js";
import { useTools } from "./tools.js";
import { HubWindows } from "./Windows.js";
import { W } from "./words.js";

export type PageKey = keyof typeof W.tabs;
const NAMES: [PageKey, string][] = [
  ["home", ""],
  ["plan", "plan"],
  ["meetings", "gorusmeler"],
  ["results", "sonuclar"],
  ["requests", "talepler"],
  ["documents", "belgeler"],
  ["people", "kisiler"],
];
export const pages = () =>
  NAMES.map(([key, name]) => ({ key, to: pageAt(name), label: W.tabs[key] }));

/** The name in the browser's tab. */
export function usePageTitle(name: string) {
  useEffect(() => {
    document.title = name;
  }, [name]);
}

/** `Top`: another bar than the customer's own, on our side. */
export function HubFrame({
  Top,
}: {
  Top?: ComponentType<{ frame: HubFrameData; menu: ReactNode }>;
}) {
  const tools = useTools();
  const frame = useQuery(frameQuery);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menu, setMenu] = useState(false);
  const left = useLeft();
  useDesk();

  if (left) return null;
  if (!frame.data) {
    return (
      <div className="p-6">
        {frame.error ? (
          codeOf(frame.error) === "not_signed_in" ? (
            <PageEmpty
              line={W.signedOut}
              action={<Button label={W.signIn} href={place().door} />}
            />
          ) : (
            <PageEmpty
              line={sayFailure(frame.error)}
              action={
                <Button
                  label={W.retry}
                  loading={frame.isFetching}
                  onPress={() => void frame.refetch()}
                />
              }
            />
          )
        ) : (
          <PageLoading blocks={["h-10 w-60", "h-60 w-full"]} />
        )}
      </div>
    );
  }
  const open = <MenuButton onPress={() => setMenu(true)} />;
  const waits = tools ? 0 : (frame.data.sides.hub?.waits ?? 0);
  return (
    <div className="relative flex h-full flex-col overflow-clip bg-night" data-frame="hub">
      {Top ? (
        <Top frame={frame.data} menu={open} />
      ) : (
        <TheirBar frame={frame.data} at="hub" address={`${place().base}${path}`} before={open} />
      )}
      <div className="relative flex min-h-0 flex-1">
        <Side open={menu} onClose={() => setMenu(false)}>
          {(onGo) => <HubMenu path={path} waits={waits} onGo={onGo} />}
        </Side>
        <main
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]"
        >
          <Outlet />
        </main>
      </div>
      {tools && <tools.Waiting />}
      <WindowLayer follow={false} />
      {tools ? <tools.Windows /> : <HubWindows />}
    </div>
  );
}

const SIGNS: Record<PageKey, LucideIcon> = {
  home: LayoutGrid,
  plan: ChartNoAxesGantt,
  meetings: CalendarDays,
  results: ChartNoAxesColumn,
  requests: MessageSquare,
  documents: FileText,
  people: Users,
};

/** The seven pages, where the workspace has its own. The number is what waits for this person. */
function HubMenu({ path, waits, onGo }: { path: string; waits: number; onGo?: () => void }) {
  const all = pages();
  const at = all.findLast((p) => path === p.to || path.startsWith(`${p.to}/`))?.to ?? pageAt();
  return (
    <nav aria-label={W.pages} className="flex min-h-0 flex-1 flex-col overflow-auto py-4">
      <MenuGroup>
        {all.map(({ key, to, label }) => (
          <MenuLine key={key} to={to} here={to === at} onGo={onGo}>
            <Sign of={SIGNS[key]} />
            <span className="flex-1">{label}</span>
            {key === "home" && waits > 0 && <Word tone="waits">{waits}</Word>}
          </MenuLine>
        ))}
      </MenuGroup>
    </nav>
  );
}
