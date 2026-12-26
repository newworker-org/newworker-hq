// Our side of İş birliğimiz, in HQ:
//
//   /musteriler                  all customers
//   /musteriler/<short>          one customer's hub, as they have it, with our tools over it
//   /musteriler/<short>/plan     and its other pages, as under /c/is-birligi
//
// From one customer to another the whole page loads anew, so nothing of the first can stand on the second.

import { type QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { RouterHistory } from "@tanstack/react-router";
import { Button } from "../../ui/parts/Button.js";
import { PageEmpty } from "../../ui/parts/PageState.js";
import { codeOf, frameQuery } from "../api.js";
import { HubFrame } from "../Frame.js";
import { Home } from "../Home.js";
import { HubApp, makeHubRouter } from "../HubApp.js";
import { Plan } from "../Plan.js";
import { setPlace } from "../place.js";
import { Tools } from "../tools.js";
import { Desk } from "./Desk.js";
import { useTheirEyes } from "./eyes.js";
import { MEETING_PAGES } from "./meetings.js";
import { OursBar } from "./OursBar.js";
import { ALL, oursPlace } from "./place.js";
import { SETUP_DESKS, SETUP_PAGES } from "./setup.js";
import { TOOLS } from "./tools.js";
import { O } from "./words.js";

function Shell() {
  const eyes = useTheirEyes();
  const { error } = useQuery(frameQuery);
  if (error && codeOf(error) === "not_found")
    return (
      <div className="p-6">
        <PageEmpty line={O.noCustomer} action={<Button label={O.toAll} href={ALL} />} />
      </div>
    );
  return (
    <Tools value={eyes ? null : TOOLS}>
      <HubFrame Top={OursBar} />
    </Tools>
  );
}

const DESKS: typeof SETUP_DESKS = { "": Desk, ...SETUP_DESKS };

/** What stands at an address of ours. `history`: for a test and the preview. */
export function oursApp(path: string, queries: QueryClient, history?: RouterHistory) {
  const word = path.slice(ALL.length + 1).split("/")[0] ?? "";
  const Page = Object.hasOwn(DESKS, word) ? DESKS[word] : undefined;
  if (Page)
    return (
      <QueryClientProvider client={queries}>
        {/* The body does not scroll in HQ, and these pages have no frame that does. */}
        <div className="h-full overflow-y-auto [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]">
          <Page />
        </div>
      </QueryClientProvider>
    );
  setPlace(oursPlace(word));
  const made = { home: Home, plan: Plan, ...MEETING_PAGES, ...SETUP_PAGES };
  return <HubApp router={makeHubRouter(history, { made, Shell })} queries={queries} />;
}
