// The preview: the real hub and the Panel beside it over the played server, and above it, outside the app, a strip that changes who is signed in
// and what day it is. Its addresses stand after a "#", so a folder of static files is enough.

import { createHashHistory } from "@tanstack/react-router";
import { StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setApiRoot } from "../src/api/client.js";
import { makeQueryClient } from "../src/api/queries.js";
import { TheirApp } from "../src/door/TheirApp.js";
import { forgetTyped } from "../src/hub/kept.js";
import { outside } from "../src/hub/nav.js";
import { theirEyes } from "../src/hub/ours/eyes.js";
import { oursApp } from "../src/hub/ours/OursApp.js";
import { ALL, oursPlace } from "../src/hub/ours/place.js";
import { place, setPlace, THEIRS } from "../src/hub/place.js";
import { outbox } from "../src/hub/sending.js";
import { windows } from "../src/ui/parts/Window.js";
import { CUSTOMERS, line, play, standIn, type Who } from "./played.js";
import { playOurs, SHORT } from "./played-ours.js";
import { playPanel } from "./played-panel.js";
import "../src/index.css";
import "./strip.css";

const KEY = "hub.preview";
/** `ours`: the same customer as one of us has it. */
type Scene = { who: Who; day: string; ours: boolean };

/** The scene is kept, so a reload shows the same customer on the same day. */
function kept(): Scene {
  try {
    const found = JSON.parse(sessionStorage.getItem(KEY) ?? "") as Scene;
    if (CUSTOMERS[found.who]?.days.includes(found.day as never))
      return { ...found, ours: found.ours === true };
  } catch {
    // The first one.
  }
  return { who: "agency", day: CUSTOMERS.agency.days[0], ours: false };
}

const addressNow = () => location.hash.slice(1).split("?")[0] ?? "";
let app: Root | null = null;
const begin = (who: Who, day: string) => {
  const theirs = play(who, day);
  return { theirs, ourSide: playOurs(who, day, 120, theirs) };
};
let both: ReturnType<typeof begin> | null = null;
/** Opens one side of the customer's day. `at`: the page to open, or the one in the address. */
function start({ who, day, ours }: Scene, at?: string) {
  app?.unmount();
  windows.reset();
  setApiRoot(ours ? "/api" : "/api/c");
  setPlace(ours ? oursPlace(SHORT[who]) : THEIRS);
  theirEyes.set(false);
  if (at !== undefined) {
    forgetTyped();
    outbox.clear();
    history.replaceState(null, "", `#${place().base}${at}`);
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ who, day, ours }));
  } catch {
    // Kept for this visit only.
  }
  // Both sides of one day stand on the same rows: what one of us publishes, the customer finds.
  both ??= begin(who, day);
  const { theirs, ourSide } = both;
  standIn(theirs, ours ? ourSide : undefined, playPanel(CUSTOMERS[who].name));
  const root = document.getElementById("root");
  if (!root) throw new Error("no #root");
  app = createRoot(root);
  app.render(
    <StrictMode>
      {ours ? (
        oursApp(addressNow(), makeQueryClient(), createHashHistory())
      ) : (
        <TheirApp history={createHashHistory()} queries={makeQueryClient()} />
      )}
    </StrictMode>,
  );
}

const inWords = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The page a side begins with, under the base of its place. */
const firstOf = ({ who, ours }: Scene) => (ours ? "" : CUSTOMERS[who].first);
/** Starts at the address that stands there, and the strip says it. */
let show = (_: Scene) => {};

function Strip() {
  const [scene, setScene] = useState(kept);
  show = (next) => {
    setScene(next);
    start(next);
  };
  /** `anew`: the day begins from its beginning. Only from one side to the other it goes on. */
  const go = (next: Scene, anew = true) => {
    if (anew) both = null;
    setScene(next);
    start(next, firstOf(next));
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
              onChange={() => go({ ...scene, who, day: CUSTOMERS[who].days[0] })}
            />
            {CUSTOMERS[who].name}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Side</legend>
        {[false, true].map((ours) => (
          <label key={String(ours)}>
            <input
              type="radio"
              name="side"
              checked={scene.ours === ours}
              onChange={() => go({ ...scene, ours }, false)}
            />
            {ours ? "newworker" : "Customer"}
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
  if (to.startsWith(ALL)) return toOurs(to);
  const now = kept();
  both = null;
  start(now, firstOf(now));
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
const first = kept();
start(
  first,
  addressNow().startsWith(first.ours ? ALL : `${THEIRS.base}/`) ? undefined : firstOf(first),
);

// A link of our side to all customers, or to another one, is a whole load on HQ. Here it is a new start.
function toOurs(to: string) {
  const short = to.slice(ALL.length + 1).split("/")[0];
  const who = (Object.keys(SHORT) as Who[]).find((one) => SHORT[one] === short) ?? kept().who;
  history.replaceState(null, "", `#${to}`);
  show({ who, day: CUSTOMERS[who].days[0], ours: true });
}
document.addEventListener(
  "click",
  (event) => {
    const link = event.target instanceof Element ? event.target.closest(`a[href^="${ALL}"]`) : null;
    const to = link?.getAttribute("href");
    if (!to) return;
    event.preventDefault();
    toOurs(to);
  },
  true,
);
