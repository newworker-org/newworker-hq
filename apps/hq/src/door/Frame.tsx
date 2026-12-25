// Task C2.3: the customer's frame (design/README.md 11.1, "A customer's person: their Brain's name, no picker, no
// house"; the bench's customer seat). The bar holds their Brain's colour and name, the tabs of their frame
// (frame/scope.ts, customerTabs) and on the right the Sahip's Davet et and the way out. No mark that opens the house,
// no picker, no search and no command bar, no Ekle, no strip: nothing of ours. Their Sor (C2.4) is a tab: one
// conversation for the frame (AskProvider, their one Brain), so a question started on Bugün goes on in Sor.
// Under the bar the same edge as ours (frame/Bar.tsx); then the page box, which scrolls inside itself.
//
// Their Brain and role come from their session (GET /api/c/session), which the service reads from their membership.

import type { MemberRole } from "@hq/contracts";
import {
  type QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import {
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useParams,
} from "@tanstack/react-router";
import { createContext, lazy, type ReactNode, Suspense, useContext, useEffect } from "react";
import { brainQuery, doorQuery, useAsked, useBrainMap } from "../api/queries.js";
import { RailButton } from "../ask/Rail.js";
import { AskProvider } from "../ask/store.js";
import { customerTabs } from "../frame/scope.js";
import { TheirViewProvider } from "../frame/View.js";
import { useLeft } from "../hub/left.js";
import { BrainMapView } from "../map/BrainMapView.js";
import { KeyboardProvider } from "../shell/keyboard.js";
import { NoLiveProvider } from "../shell/liveFeed.js";
import { NoTalkProvider, PanelProvider } from "../shell/panel.js";
import { RailProvider } from "../shell/rail.js";
import { SidePanel } from "../shell/SidePanel.js";
import { H1, middle, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Picker } from "../ui/parts/Picker.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { WindowLayer } from "../ui/parts/Window.js";
import { Unready } from "../ui/states.js";
import { DoorError, firstScreen, signOut, where } from "./api.js";
import { SignIn } from "./DoorPage.js";
import type { makeCustomerRouter } from "./routes.js";
import { W } from "./words.js";

/** Where the browser goes for the door's own pages (a full load: they are not part of the frame). */
const leave = (to: string) => window.location.assign(to);

/** For a person who has the hub too: the hub's bar with the switch, in its look, so it comes on its own. */
const PanelTop = lazy(() => import("./PanelTop.js"));

/** The door's base: the frame's addresses are written without it, the browser's with it. */
const BASE = "/c";

type Here = { slug: string; name: string; role: MemberRole; hub: boolean };
const PlaceContext = createContext<Here | null>(null);

/** Their Brain and role, as their session says. Only inside the frame. */
export function usePlace(): Here {
  const place = useContext(PlaceContext);
  if (place === null) throw new Error("usePlace needs the customer's frame above it");
  return place;
}

export function CustomerApp({
  router,
  queries,
}: {
  router: ReturnType<typeof makeCustomerRouter>;
  queries: QueryClient;
}) {
  return (
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

const LOADING = (
  <div className="p-gutter">
    <PageLoading blocks={["h-8 w-[320px]", "h-[160px] w-[720px]"]} />
  </div>
);

/** A person without a Brain has nothing here: whatever address of the frame they opened, they go on to the hub. */
function Onward({ to }: { to: string }) {
  useEffect(() => window.location.replace(to), [to]);
  return LOADING;
}

/** The root of every address under /c that is not a door page: their session, then the frame. */
export function CustomerFrame() {
  const session = useQuery({ queryKey: ["door", "session"], queryFn: where, retry: false });
  // Any call told "not signed in" shuts the frame (api/queries.ts sets this to false).
  const open = useQuery(doorQuery).data;
  if (useLeft()) return LOADING;
  if (session.error || open === false) {
    const ended =
      open === false ||
      (session.error instanceof DoorError &&
        ["not_signed_in", "no_access"].includes(session.error.refusal));
    return (
      <SignIn
        invitation={null}
        title={W.signIn}
        help={W.signInHelp}
        go={leave}
        first={ended ? W.ended : W.failed}
      />
    );
  }
  if (!session.data) return LOADING;
  if (session.data.brain === null) return <Onward to={firstScreen(session.data)} />;
  const here: Here = {
    slug: session.data.brain.slug,
    name: session.data.brain.name,
    role: session.data.role,
    hub: session.data.hub === true,
  };
  return (
    <PlaceContext.Provider value={here}>
      <PanelProvider>
        <NoTalkProvider>
          <KeyboardProvider quiet>
            <NoLiveProvider>
              <TheirViewProvider slug={here.slug}>
                <AskProvider slug={here.slug} theirs>
                  <RailProvider>
                    <Bars here={here} />
                  </RailProvider>
                </AskProvider>
              </TheirViewProvider>
            </NoLiveProvider>
          </KeyboardProvider>
        </NoTalkProvider>
      </PanelProvider>
    </PlaceContext.Provider>
  );
}

/** An address of another Brain is never drawn: it goes to their own Bugün. */
function OwnBrainOnly({ here, children }: { here: Here; children: ReactNode }) {
  const slug = useParams({ strict: false }).slug;
  if (slug !== undefined && slug !== here.slug) {
    return <Navigate to="/brains/$slug/$tab" params={{ slug: here.slug, tab: "today" }} replace />;
  }
  return <>{children}</>;
}

function Bars({ here }: { here: Here }) {
  const navigate = useNavigate();
  const path = useLocation({ select: (l) => l.pathname });
  const search = useLocation({ select: (l) => l.searchStr });
  const brain = useQuery(brainQuery(here.slug)).data?.brain;
  // Until the Brain's id comes, the colour is the one its slug gives; then the one its id gives (11.1).
  const colour = colourOf(brain?.id ?? here.slug);
  const tabs = customerTabs(here.slug).map((t) => ({ label: t.name, href: `${BASE}${t.to}` }));
  const shown = path.startsWith(BASE) ? path : `${BASE}${path}`;
  const at = (href: string) => shown === href || shown.startsWith(`${href}/`);
  // The longest tab address that holds this page: a team's page is under Ekipler, the Map under none but itself.
  const active =
    tabs
      .filter((t) => (t.href === `${BASE}/brains/${here.slug}` ? shown === t.href : at(t.href)))
      .sort((a, b) => b.href.length - a.href.length)[0]?.href ?? "";
  const go = (href: string) => void navigate({ to: href.slice(BASE.length) });
  // Where the service did not answer they are still signed in: the frame stays, and says so.
  const out = useMutation({ mutationFn: signOut, onSuccess: () => leave("/c/giris") });
  const owner = here.role === "owner";
  const davet = `${BASE}/brains/${here.slug}/davet`;
  const inviting = shown === davet;
  const asking = shown === `${BASE}/brains/${here.slug}/sor`;
  const top = (
    <header className="relative z-30 flex-none border-b border-grey-2 bg-night">
      <div className="grid h-bar grid-cols-[1fr_auto_1fr] items-center gap-6 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {asking && <RailButton />}
          <Picker
            customer
            brains={[]}
            recent={[]}
            current={{ id: here.slug, name: here.name, kind: "customer", phase: "", colour }}
          />
          <span className="lbl text-grey-5">{owner ? W.owner : W.member}</span>
        </div>
        <Tabs items={tabs} value={active} onChange={go} label="Yerler" />
        <div className="flex items-center justify-end gap-3">
          {owner && (
            <Button size="S" label={W.invite} pressed={inviting} onPress={() => go(davet)} />
          )}
          <Button
            size="S"
            label={W.signOut}
            loading={out.isPending || out.isSuccess}
            error={out.isError ? W.notSignedOut : undefined}
            onPress={() => out.mutate()}
          />
        </div>
      </div>
    </header>
  );
  return (
    <div
      className="flex h-full flex-col overflow-clip"
      data-frame="customer"
      // The HQ's own places write their links as ours (/brains/...). In their frame such a link goes through their
      // router, so it stays under /c. Anything else (a file, a mail link) is left to the browser.
      onClickCapture={(event) => {
        const link = (event.target as Element).closest?.("a[href]");
        const href = link?.getAttribute("href") ?? "";
        if (!href.startsWith("/brains/") || event.defaultPrevented) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        void navigate({ to: href });
      }}
    >
      {here.hub ? (
        <Suspense fallback={<div className="h-23 flex-none" />}>
          <PanelTop
            address={`${shown}${search}`}
            tabs={tabs}
            active={active}
            go={go}
            invite={owner ? { href: davet, on: inviting } : null}
            asking={asking}
            instead={top}
          />
        </Suspense>
      ) : (
        top
      )}
      {/* The windows (a report, P.2) sit over the page box, as in ours. */}
      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <WindowLayer contained />
        <main
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
        >
          <OwnBrainOnly here={here}>
            <Outlet />
          </OwnBrainOnly>
        </main>
        <SidePanel noTalk />
      </div>
    </div>
  );
}

/** Beyin: their Map, as they see it. Nothing to add from here, no research; asking is the Sor tab. */
export function TheirMap() {
  const { slug } = useParams({ from: "/brains/$slug" });
  const brain = useAsked(brainQuery(slug));
  const asked = useBrainMap(slug);
  useTitle(brain.data ? `Beyin · ${brain.data.brain.name}` : "Beyin");
  if (brain.data === undefined && brain.code === "not_found") return <TheirNotFound />;
  return (
    <div className="flex h-full flex-col">
      <H1 className="sr-only">Beyin</H1>
      <div className="relative min-h-0 flex-1">
        {asked.data === undefined ? (
          <div data-middle="" className={`${middle} p-gutter`}>
            <Unready asked={asked} />
          </div>
        ) : (
          <BrainMapView map={asked.data} view="their" end={null} noSor />
        )}
      </div>
    </div>
  );
}

/** An address the frame does not have: one sentence and the way to their Bugün. */
export function TheirNotFound() {
  const place = useContext(PlaceContext);
  const navigate = useNavigate();
  useTitle("Sayfa bulunamadı");
  return (
    <div className="p-gutter">
      <PageEmpty
        line="Bu adreste bir sayfa yok."
        action={
          place ? (
            <Button
              label="Bugün"
              onPress={() =>
                void navigate({
                  to: "/brains/$slug/$tab",
                  params: { slug: place.slug, tab: "today" },
                })
              }
            />
          ) : undefined
        }
      />
    </div>
  );
}
