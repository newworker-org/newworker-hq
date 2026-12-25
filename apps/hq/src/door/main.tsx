import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { DoorPage } from "./DoorPage.js";
import { CustomerApp } from "./Frame.js";
import { isDoorPage, isHubPage } from "./paths.js";
import { makeCustomerRouter } from "./routes.js";
import "../fonts.css";
import "../index.css";

const root = document.getElementById("root");
if (!root) throw new Error("door.html has no #root element");

// The door's own pages (the link, the sign-in) stand alone. Every other address under /c is their frame (C2.3),
// whose calls go to their own door's path.
const path = location.pathname;
if (!isDoorPage(path)) setApiRoot("/api/c");

// The hub comes with its own look (hub.css), so it is loaded only on its own addresses.
const Hub = lazy(async () => {
  const { HubApp, makeHubRouter } = await import("../hub/HubApp.js");
  const router = makeHubRouter();
  const queries = makeQueryClient();
  return { default: () => <HubApp router={router} queries={queries} /> };
});

createRoot(root).render(
  <StrictMode>
    {isDoorPage(path) ? (
      <DoorPage path={path} go={(to) => location.assign(to)} />
    ) : isHubPage(path) ? (
      <Suspense>
        <Hub />
      </Suspense>
    ) : (
      <CustomerApp router={makeCustomerRouter()} queries={makeQueryClient()} />
    )}
  </StrictMode>,
);
