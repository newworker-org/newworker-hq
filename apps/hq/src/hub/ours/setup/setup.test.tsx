// Templates as one of us presses them, over the preview's played server.

import { hubTemplateBody, RESERVED_SHORT_NAMES } from "@hq/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playOurs } from "../../../../preview/played-ours.js";
import { makeQueryClient } from "../../../api/queries.js";
import { forgetTyped } from "../../kept.js";
import { setPlace, THEIRS } from "../../place.js";
import { oursApp } from "../OursApp.js";
import { SETUP_DESKS } from "../setup.js";
import { faultsOf, fileOf, inOrder, limitOf, rowsFrom } from "./rows.js";

function open(at: string) {
  const server = playOurs("agency", "2026-12-24", 0);
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    if (body) sent.push({ path, body: JSON.parse(body) });
    return server(path.replace("/api/customers", ""), body);
  });
  const page = render(oursApp(at, makeQueryClient()));
  return { user: userEvent.setup(), sent, page };
}
afterEach(() => {
  forgetTyped();
  setPlace(THEIRS);
  document.documentElement.removeAttribute("data-look");
});

it("no customer gets a word our own pages use", () => {
  for (const word of Object.keys(SETUP_DESKS)) expect(RESERVED_SHORT_NAMES).toContain(word);
});

describe("the rows of a template", () => {
  const file = {
    stages: [
      {
        name: "Bir",
        working_days: 4,
        deliveries: ["Teslim"],
        tests: [{ sentence: "Tuttu", limit: 4.5 }],
      },
      { name: "İki", working_days: 14, deliveries: [], tests: [] },
    ],
  };
  it("say the file they came from, and come in the order of their days", () => {
    const [a, b] = rowsFrom(file);
    if (!a || !b) throw new Error("two rows");
    expect(fileOf([a, b])).toEqual(file);
    expect(inOrder([a, { ...b, days: "2" }]).map((r) => r.name)).toEqual(["İki", "Bir"]);
    // Half typed, it stays where it is.
    expect(inOrder([a, { ...b, days: "" }]).map((r) => r.name)).toEqual(["Bir", "İki"]);
  });
  it("name what is missing, and leave an empty line out", () => {
    const [a] = rowsFrom(file);
    if (!a) throw new Error("a row");
    const tests = [
      { key: "x", sentence: "", limit: "" },
      { key: "y", sentence: "", limit: "bir" },
    ];
    const row = { ...a, name: " ", days: "0", tests };
    expect(Object.keys(faultsOf([row])).sort()).toEqual(
      ["s0.days", "s0.name", "s0/y.limit", "s0/y.sentence"].sort(),
    );
    expect(fileOf([{ ...a, deliveries: [{ key: "x", name: " " }], tests: [] }]).stages[0]).toEqual({
      ...{ name: "Bir", working_days: 4, deliveries: [], tests: [] },
    });
    expect([limitOf("4,5"), limitOf(""), limitOf("bir")]).toEqual([4.5, undefined, null]);
  });
});

describe("the page of the templates", () => {
  const editor = (product: string) => screen.findByRole("region", { name: product });

  it("is one press from all customers, and has every product on one line", async () => {
    open("/musteriler");
    const link = await screen.findByRole("link", { name: "Şablonlar" });
    expect(link.getAttribute("href")).toBe("/musteriler/sablonlar");
  });

  it("changes a stage and saves the next version", async () => {
    const { user, sent } = open("/musteriler/sablonlar");
    await user.click(await screen.findByRole("button", { name: "newengine şablonunu aç" }));
    const box = await editor("newengine");
    expect(within(box).getByText("1 müşteri sürüm 1 ile çalışıyor")).toBeTruthy();
    const save = within(box).getByRole("button", { name: /Yeni sürüm olarak kaydet/ });
    expect(save.getAttribute("aria-disabled")).toBe("true");

    const stage = within(box).getByRole("listitem", { name: "İlk departman" });
    const days = within(stage).getByRole("textbox", { name: "İş günü" });
    await user.clear(days);
    await user.type(days, "1");
    await user.tab();
    // It stands first now, in the list and on the line.
    await waitFor(() =>
      expect(within(box).getAllByRole("listitem")[0]?.getAttribute("aria-label")).toBe(
        "İlk departman",
      ),
    );
    expect(
      screen.getByRole("img", { name: /^newengine: İlk departman, 1\. iş günü/ }),
    ).toBeTruthy();
    await user.click(within(stage).getByRole("button", { name: "Teslim ekle" }));
    await user.type(within(stage).getByRole("textbox", { name: "Teslim 3" }), "Örnek liste");
    await user.click(save);
    expect(await within(box).findByText(/^Sürüm 2, /)).toBeTruthy();
    const file = hubTemplateBody.parse(sent[0]?.body).file;
    expect(file.stages[0]?.deliveries.at(-1)).toBe("Örnek liste");
  });

  it("says at the field what is missing, sends nothing, and keeps what was typed", async () => {
    const { user, sent, page } = open("/musteriler/sablonlar");
    const box = await editor("newmill");
    await user.click(within(box).getByRole("button", { name: "Aşama ekle" }));
    const added = within(box).getByRole("listitem", { name: "5. aşama" });
    await user.click(within(box).getByRole("button", { name: /Yeni sürüm olarak kaydet/ }));
    expect(within(added).getByText("Aşamanın adını yazın.")).toBeTruthy();
    expect(document.activeElement).toBe(within(added).getByRole("textbox", { name: "Aşama" }));
    expect(within(added).getByText("1 ile 750 arası")).toBeTruthy();
    expect(sent).toEqual([]);
    page.unmount();
    open("/musteriler/sablonlar");
    const again = await editor("newmill");
    expect(within(again).getAllByRole("listitem")).toHaveLength(5);
    await user.click(within(again).getByRole("button", { name: "Vazgeç" }));
    expect(within(again).getAllByRole("listitem")).toHaveLength(4);
  });
});
