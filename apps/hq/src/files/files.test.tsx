import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "../api/client.js";
import { activeTab, tabsFor } from "../frame/scope.js";
import { open, signedIn } from "../test/open.js";
import { SAMPLE_TREE } from "./fixtures.js";
import { SIDE_DEFAULT, SIDE_MAX, SIDE_MIN } from "./layout.js";
import { startNumbers } from "./Start.js";

const ADDRESS = "/brains/ornek-danismanlik/files";

describe("the Dosyalar tab", () => {
  it("is in a Brain's tabs, after Sohbetler, at its own address", () => {
    const tabs = tabsFor({ type: "brain", slug: "ornek-danismanlik", kind: "customer" }, "our");
    expect(tabs.map((t) => t.name).slice(0, 4)).toEqual([
      "Bugün",
      "Harita",
      "Sohbetler",
      "Dosyalar",
    ]);
    expect(activeTab(tabs, ADDRESS)).toBe(3);
  });

  it("opens the page with its three parts: the Gezgin, the middle, and the Sorunlar line, the right section closed", async () => {
    open(ADDRESS);
    expect(await screen.findByRole("heading", { level: 1, name: "Dosyalar" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Gezgin" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Sorunlar" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Yan bölme" })).toBeNull();
    expect(screen.getByRole("button", { name: "Yan bölme" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("shows the four numbers of the start page from the tree's `folder`", async () => {
    open(ADDRESS);
    expect(await screen.findByText("Soldan bir dosya seçin; burada açılır.")).toBeTruthy();
    const numbers = startNumbers(SAMPLE_TREE.folder);
    expect(numbers.map((n) => n.label)).toEqual(["Dosya", "Aranabilir", "Okundu", "Sorunlu"]);
    // 43 files, 14 + 3 + 20 of them searchable or more, 20 read, 3 with a fault.
    expect(numbers.map((n) => n.n)).toEqual([43, 37, 20, 3]);
    const part = document.querySelector('[data-part="files-start"]') as HTMLElement;
    expect(await within(part).findByText("37")).toBeTruthy();
    for (const label of ["Dosya", "Aranabilir", "Okundu", "Sorunlu"])
      expect(within(part).getByText(label)).toBeTruthy();
    expect(within(part).getByText("37")).toBeTruthy();
  });

  it("says plainly when the Brain holds no file", () => {
    expect(startNumbers(null).map((n) => n.n)).toEqual([0, 0, 0, 0]);
  });

  it("never fills the middle with folders: they stand in the Gezgin, files carry their type icon", async () => {
    open(ADDRESS);
    const nav = await screen.findByRole("navigation", { name: "Gezgin" });
    await within(nav).findByText("Finans");
    expect(within(nav).getByText("Örnek sözleşme.pdf")).toBeTruthy();
    expect(nav.querySelector('img[data-icon="pdf"]')).toBeTruthy();
    expect(nav.querySelector('img[data-icon="word"]')).toBeTruthy();
    const middle = screen.getByRole("region", { name: "Dosya" });
    expect(within(middle).queryByText("Finans")).toBeNull();
  });

  it("opens the Sorunlar list from its one line, and folds it again", async () => {
    const { user } = open(ADDRESS);
    const panel = await screen.findByRole("region", { name: "Sorunlar" });
    expect(within(panel).queryByRole("list")).toBeNull();
    await user.click(within(panel).getByRole("button", { name: "Sorunlar'ı aç" }));
    expect(within(panel).getByText("Örnek tarama.pdf")).toBeTruthy();
    expect(within(panel).getByText("Okunamadı · taranmış sayfa")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Sorunlar'ı kapat" }));
    expect(within(panel).queryByRole("list")).toBeNull();
  });

  it("opens the right section on a press and remembers it", async () => {
    const { user } = open(ADDRESS);
    await user.click(await screen.findByRole("button", { name: "Yan bölme" }));
    expect(screen.getByRole("complementary", { name: "Yan bölme" })).toBeTruthy();
    expect(localStorage.getItem("nw.files.right")).toBe("1");
    localStorage.removeItem("nw.files.right");
  });
});

describe("the Gezgin's width", () => {
  const handle = () => screen.findByRole("separator", { name: "Gezgin genişliği" });
  const wide = () =>
    (document.querySelector('[data-part="files"]') as HTMLElement).style.getPropertyValue(
      "--files-side",
    );

  it("starts at the default, moves with the arrow keys within 240 and 480, and is remembered", async () => {
    localStorage.removeItem("nw.files.side");
    open(ADDRESS);
    const bar = await handle();
    expect(bar.getAttribute("aria-valuemin")).toBe(String(SIDE_MIN));
    expect(bar.getAttribute("aria-valuemax")).toBe(String(SIDE_MAX));
    expect(bar.getAttribute("aria-valuenow")).toBe(String(SIDE_DEFAULT));
    await waitFor(() => expect(wide()).toBe(`${SIDE_DEFAULT}px`));
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(bar.getAttribute("aria-valuenow")).toBe(String(SIDE_DEFAULT + 16));
    fireEvent.keyDown(bar, { key: "End" });
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(bar.getAttribute("aria-valuenow")).toBe("480");
    expect(localStorage.getItem("nw.files.side")).toBe("480");
    fireEvent.keyDown(bar, { key: "Home" });
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(bar.getAttribute("aria-valuenow")).toBe("240");
    expect(localStorage.getItem("nw.files.side")).toBe("240");
    localStorage.removeItem("nw.files.side");
  });

  it("follows the pointer when dragged, and comes back as it was kept, clamped", async () => {
    localStorage.setItem("nw.files.side", "9999");
    open(ADDRESS);
    const bar = await handle();
    expect(bar.getAttribute("aria-valuenow")).toBe("480");
    fireEvent.pointerDown(bar, { clientX: 500 });
    fireEvent.pointerMove(document, { clientX: 100 });
    expect(bar.getAttribute("aria-valuenow")).toBe("240");
    fireEvent.pointerMove(document, { clientX: 560 });
    expect(bar.getAttribute("aria-valuenow")).toBe("480");
    fireEvent.pointerMove(document, { clientX: 400 });
    fireEvent.pointerUp(document);
    expect(bar.getAttribute("aria-valuenow")).toBe("380");
    expect(localStorage.getItem("nw.files.side")).toBe("380");
    localStorage.removeItem("nw.files.side");
  });
});

describe("the tree read through the api layer", () => {
  it("asks GET files/tree with its filters in the address and reads the contract's shape", async () => {
    const { calls } = open(ADDRESS, {
      ...signedIn,
      "GET /api/brains/ornek-danismanlik/files/tree?path=Finans&sort=bytes&filter=faults": [
        200,
        SAMPLE_TREE,
      ],
    });
    const got = await api.filesTree("ornek-danismanlik", {
      path: "Finans",
      sort: "bytes",
      filter: "faults",
    });
    expect(got.folder?.files).toBe(43);
    expect(
      calls.some((c) => c.call.includes("/files/tree?path=Finans&sort=bytes&filter=faults")),
    ).toBe(true);
  });
});
