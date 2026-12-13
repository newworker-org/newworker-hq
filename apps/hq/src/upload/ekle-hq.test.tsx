// Ekle at the HQ (no Brain open): the window starts with a picker, and files dropped anywhere wait for a Brain.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { open, signedIn } from "../test/open.js";
import { windows } from "../ui/parts/Window.js";

beforeEach(() => windows.reset());

describe("Ekle at the HQ", () => {
  it("the starter opens the window with the Brain still to pick", async () => {
    const { user } = open("/today", signedIn);
    await user.click(await screen.findByRole("button", { name: /Beyne ekle/ }));
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(within(win).getByText("Hangi dosyalar eklenecek?")).toBeTruthy();
    expect(within(win).getAllByText("Hangi Beyne?").length).toBeGreaterThan(0);
  });

  it("files dropped on a page at the HQ open Kontrol and wait for a Brain", async () => {
    open("/today", signedIn);
    await screen.findByRole("button", { name: /Beyne ekle/ });
    const dropped = new File(["x"], "Örnek bırakılan.txt");
    fireEvent.drop(document.body, {
      dataTransfer: { types: ["Files"], files: [dropped], items: [] },
    });
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    await waitFor(() => expect(within(win).getByText("1 dosya seçildi.")).toBeTruthy());
    expect(within(win).getByText("Önce Beyni seçin.")).toBeTruthy();
    expect(within(win).getByText("Örnek bırakılan.txt")).toBeTruthy();
    // Başlat stands there, closed, until a Brain is picked.
    expect(within(win).getByRole("button", { name: "Başlat" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("SON YÜKLEMELER at the HQ: the last drops across the Brains, each with its Brain; a press picks that Brain", async () => {
    const { user } = open("/today", {
      ...signedIn,
      "GET /api/batches?limit=3": [200, { batches: sample.recentBatches.batches.slice(0, 2) }],
    });
    await user.click(await screen.findByRole("button", { name: /Beyne ekle/ }));
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    const list = await within(win).findByRole("region", { name: "Son yüklemeler" });
    expect(within(list).getByText("Son yüklemeler · 2")).toBeTruthy();
    const rows = within(list).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/110 dosya96 bilgi eklendi · 14 okunamadıÖrnek Danışmanlık$/),
      expect.stringMatching(/3 dosya12 bilgi eklendiÖrnek Şirket$/),
    ]);
    await user.click(rows[0] as HTMLElement);
    // The Brain is picked: the window names it, and the drop's result stands where Dosyalar was.
    await waitFor(() => expect(within(win).queryByText("Hangi dosyalar eklenecek?")).toBeNull());
    expect(within(win).getAllByText(/Örnek Danışmanlık/).length).toBeGreaterThan(0);
  });
});
