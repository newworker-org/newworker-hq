import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AWAY_MS, unattended } from "./attended.js";

beforeEach(() => {
  vi.useFakeTimers();
  window.dispatchEvent(new Event("pointerdown"));
});
afterEach(() => vi.useRealTimers());

it("says after two minutes without a touch that nobody is there, until the next one", () => {
  expect(unattended()).toBe(false);
  vi.advanceTimersByTime(AWAY_MS + 1);
  expect(unattended()).toBe(true);
  window.dispatchEvent(new KeyboardEvent("keydown"));
  expect(unattended()).toBe(false);
});

it("counts a hidden page as one without anybody", () => {
  const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  expect(unattended()).toBe(true);
  hidden.mockRestore();
});
