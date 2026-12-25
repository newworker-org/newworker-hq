// The preview: the real hub over the played server, and above it, outside the app, a strip that changes who is signed in
// and what day it is. Its addresses stand after a "#", so a folder of static files is enough.

import { createHashHistory } from "@tanstack/react-router";
import { StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setApiRoot } from "../src/api/client.js";
import { makeQueryClient } from "../src/api/queries.js";
import { forgetPlaces } from "../src/hub/Frame.js";
import { HubApp, makeHubRouter } from "../src/hub/HubApp.js";
import { forgetTyped } from "../src/hub/kept.js";
import { BASE, outside } from "../src/hub/nav.js";
import { outbox } from "../src/hub/sending.js";
import { windows } from "../src/ui/parts/Window.js";
import { CUSTOMERS, line, play, standIn, type Who } from "./played.js";
import "../src/index.css";
import "./strip.css";

setApiRoot("/api/c");
const KEY = "hub.preview";
type Scene = { who: Who; day: string };

/** The scene is kept, so a reload shows the same customer on the same day. */
function kept(): Scene {
  try {
    const found = JSON.parse(sessionStorage.getItem(KEY) ?? "") as Scene;
    if (CUSTOMERS[found.who]?.days.includes(found.day as never)) return found;
  } catch {
    // The first one.
  }
  return { who: "agency", day: CUSTOMERS.agency.days[0] };
}

let app: Root | null = null;
/** Starts the customer's day from its beginning. `at`: the page to open, or the one in the address. */
function start({ who, day }: Scene, at?: string) {
  app?.unmount();
  windows.reset();
  forgetPlaces();
  if (at) {
    forgetTyped();
    outbox.clear();
    history.replaceState(null, "", `#${BASE}${at}`);
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ who, day }));
  } catch {
    // Kept for this visit only.
  }
  standIn(play(who, day));
  const root = document.getElementById("root");
  if (!root) throw new Error("no #root");
  app = createRoot(root);
  app.render(
    <StrictMode>
      <HubApp router={makeHubRouter(createHashHistory())} queries={makeQueryClient()} />
    </StrictMode>,
  );
}

const inWords = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function Strip() {
  const [scene, setScene] = useState(kept);
  const go = (next: Scene) => {
    setScene(next);
    start(next, CUSTOMERS[next.who].first);
  };
  return (
    <>
      <span>Preview, invented data</span>
      <fieldset>
        <legend>Customer</legend>
        {(Object.keys(CUSTOMERS) as Who[]).map((who) => (
          <label key={who}>
            <input
              type="radio"
              name="who"
              checked={scene.who === who}
              onChange={() => go({ who, day: CUSTOMERS[who].days[0] })}
            />
            {CUSTOMERS[who].name}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Day</legend>
        {CUSTOMERS[scene.who].days.map((day) => (
          <label key={day}>
            <input
              type="radio"
              name="day"
              checked={scene.day === day}
              onChange={() => go({ ...scene, day })}
            />
            {inWords(day)}
          </label>
        ))}
      </fieldset>
      <label>
        <input
          type="checkbox"
          onChange={(event) => {
            line.down = event.target.checked;
          }}
        />
        Connection down
      </label>
      <output data-strip-said="" />
      <button type="button" onClick={() => go(scene)}>
        Start over
      </button>
    </>
  );
}

const say = (words: string) => {
  const said = document.querySelector("[data-strip-said]");
  if (said) said.textContent = words;
};

// The door's pages are not in the preview: the strip says it, and the day begins anew.
outside.go = (to) => {
  const now = kept();
  start(now, CUSTOMERS[now.who].first);
  say(`Signed out, goes to ${to}`);
};

// The service gives a file as a download. Here there is none: the press is taken, and the strip says what it was.
document.addEventListener(
  "click",
  (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[download]") : null;
    if (!link) return;
    event.preventDefault();
    say(`Downloads "${link.getAttribute("download")}"`);
  },
  true,
);

const strip = document.getElementById("strip");
if (!strip) throw new Error("no #strip");
createRoot(strip).render(<Strip />);
start(kept(), location.hash.startsWith(`#${BASE}/`) ? undefined : CUSTOMERS[kept().who].first);
