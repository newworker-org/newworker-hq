import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { makeQueryClient } from "./api/queries.js";
import { makeRouter } from "./router.js";
import "./fonts.css";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

// Our customers' hubs are the customer's own pages in their own look (hub.css), so they load only at their addresses.
const path = location.pathname;
const isOurs = path === "/musteriler" || path.startsWith("/musteriler/");
const Ours = lazy(async () => {
  const { oursApp } = await import("./hub/ours/OursApp.js");
  const app = oursApp(path, makeQueryClient());
  return { default: () => app };
});

createRoot(root).render(
  <StrictMode>
    {isOurs ? (
      <Suspense>
        <Ours />
      </Suspense>
    ) : (
      <App router={makeRouter()} queries={makeQueryClient()} />
    )}
  </StrictMode>,
);
