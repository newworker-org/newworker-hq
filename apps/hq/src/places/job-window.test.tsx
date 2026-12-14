// A job opens in its window over the page (his word of 14 Dec), with Tam sayfa to its own page.

import { afterEach, describe, expect, it } from "vitest";
import { windows } from "../ui/parts/Window.js";
import { jobWindowId, openJob } from "./JobWindow.js";

const ID = "00000000-0000-4000-8000-000000000101";

afterEach(() => windows.reset());

describe("the job window", () => {
  it("opens over the page, named by the tile, with its own page behind Tam sayfa", () => {
    openJob(ID, { name: "Ekle · 3 dosya · Örnek Lojistik", running: true });
    const win = windows.get().find((w) => w.id === jobWindowId(ID));
    expect(win?.title).toBe("Ekle · 3 dosya · Örnek Lojistik");
    expect(win?.href).toBe(`/jobs/${ID}`);
    expect(win?.mode).toBe("serbest");
    // A running job folds back into its tile.
    expect(win?.running).toBe(true);
    expect(typeof win?.foldTo).toBe("function");
  });

  it("opens once: a second press brings the same window", () => {
    openJob(ID);
    openJob(ID);
    expect(windows.get().filter((w) => w.id === jobWindowId(ID))).toHaveLength(1);
  });
});
