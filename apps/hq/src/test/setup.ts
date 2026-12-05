import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Only the tests that draw the app have a page. The look test runs the build in plain Node.
const page = typeof window !== "undefined";

// jsdom has no scrolling. The router asks for it on every move.
if (page) window.scrollTo = () => {};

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
