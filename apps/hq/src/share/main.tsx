import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SharePage } from "./SharePage.js";
import "../fonts.css";
import "../index.css";

const root = document.getElementById("root");
if (!root) throw new Error("share.html has no #root element");
// The address is /p/<token>.
const token = location.pathname.split("/")[2] ?? "";

createRoot(root).render(
  <StrictMode>
    <SharePage token={token} />
  </StrictMode>,
);
