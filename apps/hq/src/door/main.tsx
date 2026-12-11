import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DoorPage } from "./DoorPage.js";
import "../fonts.css";
import "../index.css";

const root = document.getElementById("root");
if (!root) throw new Error("door.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <DoorPage path={location.pathname} go={(to) => location.assign(to)} />
  </StrictMode>,
);
