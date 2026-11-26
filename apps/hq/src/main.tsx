import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { makeQueryClient } from "./api/queries.js";
import { makeRouter } from "./router.js";
import "./fonts.css";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <App router={makeRouter()} queries={makeQueryClient()} />
  </StrictMode>,
);
