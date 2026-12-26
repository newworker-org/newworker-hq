// While the report prints, the page wears the light look (hub/hub.css: the same tokens with paper's values), so it
// comes out as ink on white, not as a dark screen. It goes back after. Ctrl+P counts too.
// The foot of every sheet names the company and the page: a sheet that lies alone on a desk still says what it is.

import { useEffect } from "react";

/** A text as a CSS string: nothing in a company's name may end it. */
const quoted = (text: string) =>
  `"${text.replace(/\p{Cc}/gu, " ").replace(/["\\<]/g, (sign) => `\\${sign.charCodeAt(0).toString(16)} `)}"`;

/** The foot of the sheets. A browser that has no boxes in its margins prints none. */
export const footOf = (foot: string) =>
  `@page { @bottom-left { content: ${quoted(foot)}; } @bottom-right { content: counter(page) " / " counter(pages); } }`;

export function usePaper(foot: string) {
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
  useEffect(() => {
    if (!foot || !("adoptedStyleSheets" in document)) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(footOf(foot));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
    };
  }, [foot]);
}
