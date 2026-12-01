// Dev-only entry for screenshots. Not part of the production build (vite builds index.html only).
import { createRoot } from "react-dom/client";
import "../fonts.css";
import "../index.css";
import { Trial } from "./Trial.js";

const root = document.getElementById("root");
if (root) createRoot(root).render(<Trial />);
