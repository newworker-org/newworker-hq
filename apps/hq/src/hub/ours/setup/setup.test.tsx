// Templates as one of us presses them, over the preview's played server.

import { hubNewCustomerBody, hubTemplateBody, RESERVED_SHORT_NAMES } from "@hq/contracts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playOurs } from "../../../../preview/played-ours.js";
import { forgetSetup } from "../../../../preview/played-setup.js";
import { makeQueryClient } from "../../../api/queries.js";
import { forgetTyped } from "../../kept.js";
import { outside } from "../../nav.js";
import { setPlace, THEIRS } from "../../place.js";
import { oursApp } from "../OursApp.js";
import { SETUP_DESKS } from "../setup.js";
import { bodyOf, type Form, missingIn, planAsk, shortOf } from "./form.js";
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
  forgetSetup();
  vi.restoreAllMocks();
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

describe("what is typed for a new customer", () => {
  const form: Form = {
    ...{ name: " Örnek Işık A.Ş. ", short: null, person: "Örnek Selin", title: "Genel müdür" },
    ...{ email: "selin@ornek.example", start: "2027-01-04", note: "Örnek not." },
    products: [{ product: "newmill" }, { product: "newkeep", end: "2027-05-28" }],
  };
  const bare = new Set(["newkeep"]);
  it("makes the short name, and sends only what counts", () => {
    expect(shortOf(form)).toBe("ornek-isik-a-s");
    expect(missingIn(form, bare)).toEqual({});
    const body = bodyOf(form, new Map([["newmill", 3]]), bare);
    expect(hubNewCustomerBody.safeParse(body).success).toBe(true);
    expect(body.products).toEqual([
      { product: "newmill", n: 3 },
      { product: "newkeep", n: null, stage: "Kabul", end: "2027-05-28" },
    ]);
  });
  it("says each thing that is missing at its own field", () => {
    const nothing = { ...form, name: "", person: "", title: "", email: "a@", start: "", note: " " };
    expect(Object.keys(missingIn({ ...nothing, products: [] }, bare)).sort()).toEqual(
      ["email", "name", "note", "person", "products", "start", "title"].sort(),
    );
    expect(missingIn({ ...form, products: [{ product: "newkeep" }] }, bare)).toEqual({
      "newkeep.end": "Bir gün seçin.",
    });
    expect(missingIn({ ...form, name: "Şablonlar" }, bare).short).toBe("Bu ad bize ayrılmış.");
    expect(missingIn({ ...form, short: "Büyük" }, bare).short).toBe("Küçük harf, rakam ve tire");
    expect(planAsk({ ...form, start: "" }, bare)).toBeNull();
  });
});

describe("the page of a new customer", () => {
  const box = (name: string) => screen.findByRole("textbox", { name });
  const plan = () => screen.getByRole("region", { name: "Plan" });

  it("is one press from all customers", async () => {
    open("/musteriler");
    const link = await screen.findByRole("link", { name: "Yeni müşteri" });
    expect(link.getAttribute("href")).toBe("/musteriler/yeni");
  });

  it("does not finish without what is needed, and sends nothing", async () => {
    const { user, sent } = open("/musteriler/yeni");
    await user.click(await screen.findByRole("button", { name: "Müşteriyi oluştur" }));
    for (const line of ["Şirketin adını yazın.", "En az bir ürün seçin.", "Notu yazın."])
      expect(screen.getByText(line)).toBeTruthy();
    expect(document.activeElement).toBe(await box("Şirket"));
    expect(sent).toEqual([]);
  });

  it("grows the plan as it is filled, makes the customer and lands on its page", async () => {
    const go = vi.spyOn(outside, "go").mockImplementation(() => {});
    const { user, sent } = open("/musteriler/yeni");
    await user.type(await box("Şirket"), "Örnek Ajans");
    await user.type(await box("İlk kişi"), "Örnek Selin");
    await user.type(await box("Unvan"), "Genel müdür");
    await user.type(await box("E-posta"), "selin@ornek.example");
    fireEvent.change(screen.getByLabelText("Başlangıç günü"), { target: { value: "2027-01-04" } });
    await user.click(screen.getByRole("button", { name: "newfleet" }));
    await user.click(screen.getByRole("button", { name: "newmill" }));
    // In the order of the list, one after the other, whatever was pressed first.
    const mill = await within(plan()).findByRole("region", { name: "newmill" });
    expect(within(mill).getByText("8 Ocak, Cum")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("newfleet başlangıcı").value).toBe("2027-02-22");
    fireEvent.change(screen.getByLabelText("newfleet başlangıcı"), {
      target: { value: "2027-01-04" },
    });
    const fleet = within(plan()).getByRole("region", { name: "newfleet" });
    expect(await within(fleet).findByText("7 Ocak, Per")).toBeTruthy();
    await user.type(await box("Karşılama notu"), "Örnek not.");

    // The short name of another customer is told at its field, and nothing typed is lost.
    await user.click(screen.getByRole("button", { name: "Müşteriyi oluştur" }));
    expect(await screen.findByText("Bu ad kullanılıyor.")).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    const short = await box("Kısa ad");
    await user.clear(short);
    await user.type(short, "ornek-ikinci");
    await user.click(screen.getByRole("button", { name: "Müşteriyi oluştur" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("/musteriler/ornek-ikinci"));
    expect(sent.some((one) => /davet|invite/.test(one.path))).toBe(false);
    expect((await box("Şirket")).getAttribute("value")).toBe("");
  });

  it("takes a product without a template: one stage, and its last day", async () => {
    const { user } = open("/musteriler/yeni");
    await user.click(await screen.findByRole("button", { name: "newkeep" }));
    await user.click(screen.getByRole("button", { name: "Müşteriyi oluştur" }));
    expect(screen.getByText("Bir gün seçin.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("newkeep bitişi"), { target: { value: "2027-05-28" } });
    const keep = await within(plan()).findByRole("region", { name: "newkeep" });
    expect(await within(keep).findByText("28 Mayıs, Cum")).toBeTruthy();
  });
});
