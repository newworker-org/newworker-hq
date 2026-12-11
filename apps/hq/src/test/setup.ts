import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Only the tests that draw the app have a page. The look test runs the build in plain Node.
const page = typeof window !== "undefined";

// jsdom has no scrolling. The router asks for it on every move.
if (page) window.scrollTo = () => {};

// findBy and waitFor give up after 1 s by default. CI draws a whole page in jsdom on a shared machine: a page that
// took 0.3 s here took more than 1 s there, and the same test failed once on "Unable to find role=list" (src/sheets,
// 11 Dec) and passed on the next run. A wait that ends when the thing is there costs nothing when it comes at once.
// The limit is under the test's own 5 s, so a thing that never comes is still said in words, not as a timeout.
if (page) configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (page) {
    document.title = "";
    // What a test kept in the browser (the zones' Sabit and Gizli) never reaches the next test.
    try {
      localStorage.removeItem("hq.side");
      localStorage.removeItem("hq.deck");
    } catch {
      // Nothing kept.
    }
  }
});
