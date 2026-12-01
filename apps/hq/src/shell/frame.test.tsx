import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { KeyboardProvider, useVerb } from "./keyboard.js";
import { PanelProvider, usePanel } from "./panel.js";

const bar = () => screen.getByRole("combobox", { name: "Komut çubuğu" });
const side = () => screen.getByRole("complementary", { hidden: true });
const options = () => screen.queryAllByRole("option").map((o) => o.textContent ?? "");

describe("the command bar", () => {
  it("is in the top bar, shows its key, and `/` puts the cursor in it", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    expect(within(screen.getByRole("banner")).getByRole("combobox")).toBe(bar());
    expect(within(screen.getByRole("banner")).getByText("/", { selector: "kbd" })).toBeTruthy();
    expect(document.activeElement).not.toBe(bar());
    await user.keyboard("/");
    expect(document.activeElement).toBe(bar());
    // The slash is the key, not text.
    expect(bar()).toHaveProperty("value", "");
  });

  it("text and Enter is a question: the side panel opens in conversation mode, holding the text", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.click(bar());
    await user.type(bar(), "Örnek Enerji ne zaman toplantı yapacak?{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    const panel = within(side());
    expect(panel.getByText("Örnek Enerji ne zaman toplantı yapacak?")).toBeTruthy();
    expect(panel.getByText(/bir sonraki adımda yapılacak/)).toBeTruthy();
    // The page stays alive beside it.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Brains");
    expect(bar()).toHaveProperty("value", "");
  });

  it("a question is never lost: Esc lets go of the panel, and the panel brings it back", async () => {
    const { user } = open("/live");
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "Ne var ne yok?{Enter}");
    // Enter sent it and left the bar.
    expect(document.activeElement).not.toBe(bar());
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Konuşma: paneli aç" }));
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getByText("Ne var ne yok?")).toBeTruthy();
    // Let go again: the way back is there again.
    await user.click(within(side()).getByRole("button", { name: "Paneli kapat" }));
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("the panel never opens by itself", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(bar());
    await user.type(bar(), "Ener");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("button", { name: /paneli aç/ })).toBeNull();
  });

  it("a name jumps: places and Brains, and Turkish letters fold", async () => {
    const isik = {
      ...sample.brains[2],
      id: sample.own.id.replace(/10$/, "99"),
      slug: "ornek-isik",
      name: "Örnek Işık",
    };
    const replies = {
      ...signedIn,
      "GET /api/brains": [200, { brains: [...sample.brains, isik] }],
      "GET /api/brains/ornek-isik": [200, { ...sample.brain, brain: isik }],
    } as const;
    const { user } = open("/live", replies);
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "ornek isik");
    await waitFor(() => expect(options()[0]).toMatch(/^Örnek Işık/));
    await user.clear(bar());
    await user.type(bar(), "Isik");
    await waitFor(() => expect(options()).toHaveLength(1));
    expect(options()[0]).toMatch(/^Örnek Işık/);
    await user.keyboard("{ArrowDown}{Enter}");
    await headingIs("Örnek Işık");
    expect(bar()).toHaveProperty("value", "");
  });

  it("a place by name: Canlı goes to Live", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(bar());
    expect(options().map((o) => o.replace(/YER$/, ""))).toEqual(
      expect.arrayContaining(["Ana sayfa", "Beyinler", "Canlı"]),
    );
    await user.type(bar(), "can");
    await user.keyboard("{ArrowDown}{Enter}");
    await headingIs("Live");
  });

  it("a whole name and Enter jumps; text that matches no name is a question", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(bar());
    await user.type(bar(), "Canlı{Enter}");
    await headingIs("Live");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.click(bar());
    await user.type(bar(), "ORNEK DANISMANLIK{Enter}");
    await headingIs("Örnek Danışmanlık");
    await user.click(bar());
    await user.type(bar(), "Can{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getByText("Can")).toBeTruthy();
  });

  it("shows the top 7 as you type", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...sample.brains[2],
      id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
      slug: `ornek-deneme-${i}`,
      name: `Örnek Deneme ${i}`,
    }));
    const { user } = open("/live", { ...signedIn, "GET /api/brains": [200, { brains: many }] });
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "deneme");
    await waitFor(() => expect(options()).toHaveLength(7));
  });

  it("a `>` starts a command: verbs by name, each with its key", async () => {
    const { user } = open("/live");
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), ">kayd");
    expect(options()).toEqual(["KaydetEYLEMk"]);
    await user.clear(bar());
    await user.type(bar(), ">");
    expect(options()).toHaveLength(7);
    // A verb no page has yet says so plainly, and nothing is lost.
    await user.clear(bar());
    await user.type(bar(), ">yeniden oku");
    await user.keyboard("{ArrowDown}{Enter}");
    expect((await screen.findByRole("status")).textContent).toMatch(/henüz yapılmadı/);
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("codes T-, F- and K- do not exist yet: such text is a question, with no suggestion", async () => {
    const { user } = open("/live");
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "T-12");
    expect(options()).toEqual([]);
    await user.keyboard("{Enter}");
    expect(within(side()).getByText("T-12")).toBeTruthy();
  });

  it("Esc goes in order: the suggestions, the text field, then the panel", async () => {
    const { user } = open("/live");
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "x{Enter}");
    await user.click(bar());
    await user.type(bar(), "ca");
    expect(options().length).toBeGreaterThan(0);
    await user.keyboard("{Escape}");
    expect(options()).toEqual([]);
    expect(document.activeElement).toBe(bar());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(document.activeElement).not.toBe(bar());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("asks for the Brains' names only when the bar is used", async () => {
    const { user, count } = open("/live");
    await headingIs("Live");
    expect(count("GET /api/brains")).toBe(0);
    await user.click(bar());
    await waitFor(() => expect(count("GET /api/brains")).toBe(1));
  });
});

describe("the keys", () => {
  it("? opens the key map: every verb and its key on one screen; Esc closes it", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.keyboard("?");
    const map = await screen.findByRole("dialog", { name: "Tuşlar" });
    const text = map.textContent ?? "";
    for (const [name, key] of [
      ["Sor", "/"],
      ["Kaynaklar", "s"],
      ["Kaydet", "k"],
      ["Yanlış işaretle", "w"],
      ["Rapor hazırla", "Shift+r"],
      ["Durdur", "."],
    ]) {
      expect(text).toContain(`${name}${key}`);
    }
    expect(within(map).getByText("DAHA")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the ? button in the bar shows its key and opens the same map", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    const button = within(screen.getByRole("banner")).getByRole("button", { name: "Tuşlar" });
    expect(within(button).getByText("?", { selector: "kbd" })).toBeTruthy();
    await user.click(button);
    expect(await screen.findByRole("dialog", { name: "Tuşlar" })).toBeTruthy();
  });

  it("Esc closes the key map first, and the panel on the next one", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(bar());
    await user.type(bar(), "x{Enter}");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Konuşma: paneli aç" }));
    await user.keyboard("?");
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("g and then a letter goes to a place that exists", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.keyboard("gc");
    await headingIs("Live");
    await user.keyboard("gh");
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Örnek Şirket"),
    );
    await user.keyboard("gb");
    await headingIs("Brains");
    // A letter with no place goes nowhere, and does not wait for the next key.
    await user.keyboard("gx");
    await user.keyboard("c");
    await headingIs("Brains");
  });

  it("single letters are dead while the cursor is in a text field", async () => {
    const { user } = open("/brains");
    await headingIs("Brains");
    await user.click(bar());
    await user.keyboard("?");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar()).toHaveProperty("value", "?");
    await user.clear(bar());
    await user.keyboard("gc");
    await headingIs("Brains");
    expect(bar()).toHaveProperty("value", "gc");
    await user.clear(bar());
    await user.keyboard("/");
    expect(bar()).toHaveProperty("value", "/");
  });

  it("single letters are dead in the New Brain form too", async () => {
    const { user } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
    const name = await screen.findByRole("textbox", { name: "NAME" });
    await user.type(name, "?gc/");
    expect(name).toHaveProperty("value", "?gc/");
    expect(screen.queryByRole("dialog", { name: "Tuşlar" })).toBeNull();
  });
});

describe("the panel's key", () => {
  it(", lets go of the panel and brings it back; typed into the bar it is only a comma", async () => {
    const { user } = open("/live");
    await headingIs("Live");
    await user.click(bar());
    await user.type(bar(), "Ne kadar?{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getByText("Ne kadar?")).toBeTruthy();
    await user.click(bar());
    await user.keyboard(",");
    expect(bar()).toHaveProperty("value", ",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
  });
});

function Two() {
  const panel = usePanel();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          panel.open("conversation", { text: "Ne kadar?" });
          panel.open("fact", { id: "F-1" });
        }}
      >
        Aç
      </button>
      <output>{panel.state.current?.kind ?? "yok"}</output>
    </>
  );
}

describe("the panel and the page", () => {
  it("Backspace goes back on the back line, never Esc", async () => {
    const root = createRootRoute({
      component: () => (
        <PanelProvider>
          <KeyboardProvider>
            <Two />
          </KeyboardProvider>
        </PanelProvider>
      ),
    });
    render(
      <RouterProvider
        router={createRouter({
          routeTree: root,
          history: createMemoryHistory({ initialEntries: ["/"] }),
        })}
      />,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Aç" }));
    expect(screen.getByRole("status").textContent).toBe("fact");
    await user.keyboard("{Backspace}");
    expect(screen.getByRole("status").textContent).toBe("conversation");
  });

  it("on a page of two columns, one folds while the panel is open between 1024 and 1599 px", async () => {
    const { user } = open("/brains/ornek-danismanlik");
    await headingIs("Örnek Danışmanlık");
    const grid = screen.getByText("Identity").closest("section")?.parentElement;
    expect(grid?.className).toContain("group-data-[panel=open]/frame:side:max-wide:grid-cols-1");
    const frame = document.querySelector("[data-panel]");
    expect(frame?.getAttribute("data-panel")).toBe("closed");
    await user.click(bar());
    await user.type(bar(), "Ne kadar?{Enter}");
    expect(frame?.getAttribute("data-panel")).toBe("open");
    await user.keyboard("{Escape}");
    expect(frame?.getAttribute("data-panel")).toBe("closed");
  });

  it("from 1600 px the middle is left-aligned, so nothing slides when the panel opens", async () => {
    open("/brains");
    await headingIs("Brains");
    expect(
      screen.getByRole("heading", { level: 1 }).closest("div.max-w-page")?.className,
    ).toContain("wide:page-left");
  });
});

function Probe({ run }: { run: () => void }) {
  useVerb("keep", run);
  return (
    <>
      <input aria-label="Metin" />
      <button type="button">Düğme</button>
    </>
  );
}

describe("a verb's key calls what the page gave it", () => {
  function show(run: () => void) {
    const root = createRootRoute({
      component: () => (
        <PanelProvider>
          <KeyboardProvider>
            <Probe run={run} />
          </KeyboardProvider>
        </PanelProvider>
      ),
    });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(<RouterProvider router={router} />);
    return userEvent.setup();
  }

  it("k runs Kaydet; the same key typed into a text field does not", async () => {
    const run = vi.fn();
    const user = show(run);
    await user.click(await screen.findByRole("textbox", { name: "Metin" }));
    await user.keyboard("kkk");
    expect(run).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Düğme" }));
    await user.keyboard("k");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("with Ctrl or Meta the key keeps its own job", async () => {
    const run = vi.fn();
    const user = show(run);
    await screen.findByRole("textbox", { name: "Metin" });
    await user.keyboard("{Control>}k{/Control}");
    expect(run).not.toHaveBeenCalled();
  });
});
