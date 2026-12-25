// While the report prints, the page wears the light look (hub/hub.css: the same tokens with paper's values), so it
// comes out as ink on white, not as a dark screen. It goes back after. Ctrl+P counts too.

import { useEffect } from "react";

export function usePaper() {
  useEffect(() => {
    const root = document.documentElement;
    let before: string | null = null;
    const on = () => {
      before = root.getAttribute("data-look");
      root.setAttribute("data-look", "light");
    };
    const off = () => {
      if (before === null) root.removeAttribute("data-look");
      else root.setAttribute("data-look", before);
    };
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    return () => {
      window.removeEventListener("beforeprint", on);
      window.removeEventListener("afterprint", off);
    };
  }, []);
}
