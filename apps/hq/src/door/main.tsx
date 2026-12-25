import { createBrowserHistory } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { DoorPage } from "./DoorPage.js";
import { isDoorPage } from "./paths.js";
import { TheirApp } from "./TheirApp.js";
import "../fonts.css";
import "../index.css";

const root = document.getElementById("root");
if (!root) throw new Error("door.html has no #root element");

// The door's own pages (the link, the sign-in) stand alone. Every other address under /c is their frame (C2.3),
// whose calls go to their own door's path.
const path = location.pathname;
if (!isDoorPage(path)) setApiRoot("/api/c");

createRoot(root).render(
  <StrictMode>
    {isDoorPage(path) ? (
      <DoorPage path={path} go={(to) => location.assign(to)} />
    ) : (
      <TheirApp history={createBrowserHistory()} queries={makeQueryClient()} />
    )}
  </StrictMode>,
);
