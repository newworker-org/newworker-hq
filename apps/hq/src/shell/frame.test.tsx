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
import { headingIs, OWN, open, openGit, signedIn } from "../test/open.js";
import { KeyboardProvider, useVerb } from "./keyboard.js";
import { PanelProvider, usePanel } from "./panel.js";

const field = () => screen.getByRole("combobox", { name: "Git" });
const side = () => screen.getByRole("complementary", { hidden: true });
const options = () => screen.queryAllByRole("option").map((o) => o.textContent ?? "");
/** Sor in a Brain: the open button of the one bar at the bottom right (frame/AskBar.tsx). */
const sor = () => screen.getByRole("button", { name: /^Sor: aç/ });
const home = () => headingIs("Örnek Şirket");
const git = () => within(screen.getByRole("banner")).getByRole("button", { name: /^Git/ });

describe("the top line", () => {
  it("holds where you are on the left and search with its key and the person on the right, and no bar", async () => {
    open("/brains");
    await headingIs("Beyinler");
    const banner = within(screen.getByRole("banner"));
    expect(banner.queryByRole("combobox")).toBeNull();
    expect(banner.queryByRole("textbox")).toBeNull();
    // The key shows on hover, with the action's name, not at rest in small mono type.
    expect(within(git()).getByRole("tooltip", { hidden: true }).textContent).toBe("Git  /");
    expect(banner.queryByRole("button", { name: /^Sor/ })).toBeNull();
    expect(screen.getByRole("banner").querySelector("kbd")).toBeNull();
    expect(git().querySelector("[role=tooltip]")?.className).toContain("group-hover:block");
    expect(git().querySelector("[role=tooltip]")?.className).toContain("hidden");
    // The row of places, as the preview: the current one is marked.
    expect(banner.getByRole("link", { name: "Beyinler" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("carries the logo: the Frame mark with its yellow square, and the word, at the top left", async () => {
    open("/brains");
    await headingIs("Beyinler");
    const home = within(screen.getByRole("banner")).getByRole("link", { name: "HQ · Bugün" });
    const logo = home.querySelector("svg");
    expect(logo).toBeTruthy();
    // The yellow square is always there: the mark has no plain form any more (his word, 3 Dec 3:48 PM).
    const square = logo?.querySelector("rect");
    expect(square?.getAttribute("class")).toContain("fill-yellow");
    expect([square?.getAttribute("x"), square?.getAttribute("width")]).toEqual(["16", "8"]);
    expect(logo?.querySelector("path")?.getAttribute("d")).toBe("M14 1.25H1.25V22.75H22.75V10");
    expect(home.innerHTML).not.toContain("M0 0H9V6H15V15H0Z");
  });

  it('"Sor" in a Brain opens the column and the column lets go of it; it never opens by itself', async () => {
    const { user } = open(OWN);
    await home();
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.click(sor());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    // The bar steps aside while the column is open: one field, not two.
    expect(screen.queryByRole("button", { name: /^Sor: aç/ })).toBeNull();
    await user.click(within(side()).getByRole("button", { name: "Kapat" }));
    expect(side().getAttribute("aria-hidden")).toBe("true");
    expect(sor()).toBeTruthy();
  });

  it("the Sor bar names the Brain it asks, and its menu picks another one (G0, 12 Dec)", async () => {
    const { user } = open(OWN);
    await home();
    const bar = () => document.querySelector("[data-ask-bar]") as HTMLElement;
    const pick = within(bar()).getByRole("button", { name: /^Beyin:/ });
    expect(pick.textContent).toContain("Örnek Şirket");
    await user.click(pick);
    const items = await screen.findAllByRole("menuitemradio");
    await user.click(
      items.find((i) => i.textContent?.includes("Örnek Danışmanlık")) as HTMLElement,
    );
    expect(within(bar()).getByRole("textbox").getAttribute("placeholder")).toBe(
      "Örnek Danışmanlık Beynine sor",
    );
    expect(within(bar()).getByRole("button", { name: /^Beyin:/ }).textContent).toContain(
      "Örnek Danışmanlık",
    );
  });

  it('"Sor" carries the answer-ready mark only while the panel is closed, and one control holds both jobs', async () => {
    const { user } = open(OWN);
    await home();
    expect(screen.queryByRole("button", { name: /^Paneli aç/ })).toBeNull();
    await user.click(sor());
    // The first Esc leaves the field, the second lets go of the panel.
    await user.keyboard("{Escape}{Escape}");
    // Closed, holding what it showed: Sor brings it back as it was.
    await user.click(sor());
    expect(side().getAttribute("aria-hidden")).toBe("false");
  });
});

describe("Git", () => {
  it("is a button with its key; `/` opens it with the cursor in the field, and Esc leaves it", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.keyboard("/");
    expect(document.activeElement).toBe(field());
    // The slash is the key, not text.
    expect(field()).toHaveProperty("value", "");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(git());
  });

  it("a question is handed over from the list's last row: the panel opens holding the text", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await openGit(user);
    await user.type(field(), "Örnek Enerji ne zaman toplantı yapacak?");
    const last = screen.getAllByRole("option").at(-1);
    expect(last?.textContent).toMatch(/^Beyne sor: "Örnek Enerji ne zaman toplantı yapacak\?"/);
    await user.keyboard("{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    const panel = within(side());
    // The question is asked at once: it shows as the question of a turn, and the title.
    expect(panel.getAllByText("Örnek Enerji ne zaman toplantı yapacak?").length).toBeGreaterThan(0);
    expect(panel.getByRole("status").textContent).toMatch(/^Kaynakları arıyor…/);
    // The list is gone, the page stays alive beside it, and the cursor is in the panel's field.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Beyinler");
    await waitFor(() => expect(side().contains(document.activeElement)).toBe(true));
  });

  it("clicking the last row hands the question over too", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "Ne var ne yok?");
    await user.click(screen.getAllByRole("option").at(-1) as HTMLElement);
    expect(within(side()).getAllByText("Ne var ne yok?").length).toBeGreaterThan(0);
  });

  it("never shows an answer: the list holds names, verbs and the hand-over row, nothing more", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "Ne kadar?");
    expect(options()).toEqual(['Beyne sor: "Ne kadar?"Sor']);
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("a question is never lost: Esc lets go of the panel, and Sor brings it back", async () => {
    const { user } = open(OWN);
    await home();
    await openGit(user);
    await user.type(field(), "Ne var ne yok?{Enter}");
    await user.keyboard("{Escape}{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.click(sor());
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getAllByText("Ne var ne yok?").length).toBeGreaterThan(0);
    await user.click(within(side()).getByRole("button", { name: "Kapat" }));
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("Esc that closes the panel from inside it sends the focus to Sor", async () => {
    const { user } = open(OWN);
    await home();
    await openGit(user);
    await user.type(field(), "Ne var ne yok?{Enter}");
    await waitFor(() => expect(side().contains(document.activeElement)).toBe(true));
    // The first Esc leaves the field, the second lets go of the panel. The focus ends on Sor.
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(sor()));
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
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "ornek isik");
    await waitFor(() => expect(options()[0]).toMatch(/^Örnek Işık/));
    await user.clear(field());
    await user.type(field(), "Isik");
    await waitFor(() => expect(options()).toHaveLength(2));
    expect(options()[0]).toMatch(/^Örnek Işık/);
    await user.keyboard("{ArrowDown}{Enter}");
    await headingIs("Örnek Işık");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("a place by name: Geçmiş goes to Live", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await openGit(user);
    expect(options().map((o) => o.replace(/Yer$/, ""))).toEqual(
      expect.arrayContaining(["Bugün", "Beyinler", "Geçmiş"]),
    );
    await user.type(field(), "geç");
    await user.keyboard("{ArrowDown}{Enter}");
    await headingIs("Geçmiş");
  });

  it("a whole name and Enter jumps; text that matches no name is a question", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await openGit(user);
    await user.type(field(), "Geçmiş{Enter}");
    await headingIs("Geçmiş");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await openGit(user);
    await user.type(field(), "ORNEK DANISMANLIK{Enter}");
    await headingIs("Örnek Danışmanlık");
    await openGit(user);
    await user.type(field(), "Can{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getAllByText("Can").length).toBeGreaterThan(0);
  });

  it("shows the top 7 names as you type, and the hand-over row after them", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...sample.brains[2],
      id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
      slug: `ornek-deneme-${i}`,
      name: `Örnek Deneme ${i}`,
    }));
    const { user } = open("/live", { ...signedIn, "GET /api/brains": [200, { brains: many }] });
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "deneme");
    await waitFor(() => expect(options()).toHaveLength(8));
    expect(options()[7]).toMatch(/^Beyne sor/);
  });

  it("a `>` starts a command, and lists only verbs a page handles: /live handles only Ekle, so no other row, no dead key", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), ">");
    // Ekle is handled at the HQ level too (its window starts with a Brain to pick); nothing else is.
    expect(options()).toEqual(["EkleEylema"]);
    await user.clear(field());
    await user.type(field(), ">rap");
    expect(options()).toEqual([]);
    expect(screen.queryByText("Rapor hazırla")).toBeNull();
    expect(screen.queryByText("Eylem")).toBeNull();
  });

  it("codes T-, F- and K- do not exist yet: such text has only the hand-over row", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "T-12");
    expect(options()).toEqual(['Beyne sor: "T-12"Sor']);
    await user.keyboard("{Enter}");
    expect(within(side()).getAllByText("T-12").length).toBeGreaterThan(0);
  });

  it("Esc goes in order: the list and its field, then the panel", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "x{Enter}");
    await openGit(user);
    await user.type(field(), "ca");
    expect(options().length).toBeGreaterThan(0);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("asks for the Brains once: the strip's numbers and Git share the one answer", async () => {
    const { user, count } = open("/live");
    await headingIs("Geçmiş");
    // The bottom strip's numbers at the HQ are the Brains' (W2.1); Git reads the same answer.
    await waitFor(() => expect(count("GET /api/brains")).toBe(1));
    await openGit(user);
    expect(count("GET /api/brains")).toBe(1);
  });
});

describe("the keys", () => {
  it("? opens the key map: the frame keys, and no verb a screen has not taken; Esc closes it", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await user.keyboard("?");
    const map = await screen.findByRole("dialog", { name: "Tuşlar" });
    const text = map.textContent ?? "";
    for (const [name, key] of [
      ["Tuşlar", "?"],
      ["Git", "/"],
      ["Bugün", "gh"],
    ]) {
      expect(text).toContain(`${name}${key}`);
    }
    expect(text).not.toContain("Rapor hazırla");
    expect(within(map).queryByText("DAHA")).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the bar has no ? button (frame round 3): the key alone opens the map", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    expect(within(screen.getByRole("banner")).queryByRole("button", { name: "Tuşlar" })).toBeNull();
    await user.keyboard("?");
    expect(await screen.findByRole("dialog", { name: "Tuşlar" })).toBeTruthy();
  });

  it("Esc closes the key map first, and the panel on the next one", async () => {
    const { user } = open(OWN);
    await home();
    await openGit(user);
    await user.type(field(), "x{Enter}");
    await user.keyboard("{Escape}{Escape}");
    await user.click(sor());
    await user.keyboard("{Escape}");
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
    await headingIs("Beyinler");
    await user.keyboard("gc");
    await headingIs("Geçmiş");
    // Bugün is where g h goes (it said Bugün and went to the Map).
    await user.keyboard("gh");
    await headingIs("Bugün");
    await user.keyboard("gb");
    await headingIs("Beyinler");
    // A letter with no place goes nowhere, and does not wait for the next key.
    await user.keyboard("gx");
    await user.keyboard("c");
    await headingIs("Beyinler");
  });

  it("single letters are dead while the cursor is in a text field", async () => {
    const { user } = open("/brains");
    await headingIs("Beyinler");
    await openGit(user);
    await user.keyboard("?");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveProperty("value", "?");
    await user.clear(field());
    await user.keyboard("gc");
    await headingIs("Beyinler");
    expect(field()).toHaveProperty("value", "gc");
    await user.clear(field());
    await user.keyboard("/,s");
    expect(field()).toHaveProperty("value", "/,s");
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("single letters are dead in the New Brain form too", async () => {
    const { user } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    await user.click(await screen.findByText("Sektör Beyni"));
    const name = await screen.findByRole("textbox", { name: "Ad" });
    await user.type(name, "?gc/");
    expect(name).toHaveProperty("value", "?gc/");
    expect(screen.queryByRole("dialog", { name: "Tuşlar" })).toBeNull();
  });
});

describe("the panel's key", () => {
  it(', is "Sor": it opens the panel empty when it never held anything', async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    // The cursor is in the panel's one field.
    const box = within(side()).getByRole("textbox", { name: "Beyin'e sor" });
    expect(document.activeElement).toBe(box);
  });

  it(", with the panel open moves the cursor into its field; closed it brings the panel back; typed into the bar it is only a comma", async () => {
    const { user } = open("/live");
    await headingIs("Geçmiş");
    await openGit(user);
    await user.type(field(), "Ne kadar?{Enter}");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    await user.keyboard("{Escape}");
    expect(document.activeElement).not.toBe(
      within(side()).getByRole("textbox", { name: "Beyin'e sor" }),
    );
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(document.activeElement).toBe(
      within(side()).getByRole("textbox", { name: "Beyin'e sor" }),
    );
    await user.keyboard("{Escape}{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    await user.keyboard(",");
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getAllByText("Ne kadar?").length).toBeGreaterThan(0);
    await openGit(user);
    await user.keyboard(",");
    expect(field()).toHaveProperty("value", ",");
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
          panel.open("fact", { slug: "ornek-sirket", id: "F-1" });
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

  it("a Brain's Map stays while the panel opens and closes beside it", async () => {
    const { user } = open("/brains/ornek-danismanlik");
    await headingIs("Örnek Danışmanlık");
    expect(await screen.findByRole("searchbox", { name: "Haritada ara" })).toBeTruthy();
    const frame = document.querySelector("[data-panel]");
    expect(frame?.getAttribute("data-panel")).toBe("closed");
    await openGit(user);
    await user.type(field(), "Ne kadar?{Enter}");
    expect(frame?.getAttribute("data-panel")).toBe("open");
    await user.keyboard("{Escape}{Escape}");
    expect(frame?.getAttribute("data-panel")).toBe("closed");
    expect(screen.getByRole("searchbox", { name: "Haritada ara" })).toBeTruthy();
  });

  it("from 1600 px the middle is left-aligned, so nothing slides when the panel opens", async () => {
    // Geçmiş is a list page and takes the whole width (Page full); the not-found page keeps the middle.
    open("/nowhere");
    await headingIs("Sayfa bulunamadı");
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

  it("k runs Sakla; the same key typed into a text field does not", async () => {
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
