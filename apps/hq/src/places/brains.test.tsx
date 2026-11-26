import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { open, signedIn } from "../test/open.js";
import { shortDay } from "./Brains.js";

const heading = () => screen.findByRole("heading", { level: 1 });

it("Brains groups the other Brains by state and never lists our own", async () => {
  open("/brains");
  const table = within(await screen.findByRole("table"));
  const groups = table.getAllByRole("rowgroup").slice(1);
  const names = groups.map((group) =>
    within(group)
      .getAllByRole("row")
      .map((row) => (row.querySelector("a") ?? row.querySelector("th"))?.textContent),
  );
  expect(names).toEqual([
    ["CUSTOMERS", "Örnek Lojistik"],
    ["PROSPECTS", "Örnek Enerji"],
    ["TARGETS", "Örnek Danışmanlık", "Örnek Yapı"],
    ["SECTOR BRAINS", "Örnek Sektör"],
  ]);
  expect(table.queryByText(sample.own.name)).toBeNull();
  const row = table.getByRole("link", { name: "Örnek Enerji" }).closest("tr");
  expect(Array.from(row?.cells ?? [], (c) => c.textContent)).toEqual([
    "",
    "Örnek Enerji",
    "Energy",
    "17 claims",
    "5 gaps",
    "Mon 30 Nov",
  ]);
});

it("a day is written short, in English", () => {
  expect(shortDay("2026-12-03")).toBe("Thu 3 Dec");
});

it("Brains says so when there is no other Brain", async () => {
  open("/brains", { ...signedIn, "GET /api/brains": [200, { brains: [sample.own] }] });
  expect(await screen.findByText("No Brains yet.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("a row opens the Brain: name, state, views, and the sections in their order", async () => {
  const { user } = open("/brains");
  await user.click(await screen.findByRole("link", { name: "Örnek Danışmanlık" }));
  expect((await heading()).textContent).toBe("Örnek Danışmanlık");
  expect(screen.getByText("TARGET")).toBeTruthy();
  const sections = within(screen.getByRole("region", { name: "Sections" }));
  expect(sections.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Identity7",
    "Business4",
    "People0",
    "Data0",
    "Pain0",
    "Fit0",
  ]);
  expect(screen.getByText("No cloud yet.")).toBeTruthy();

  const views = within(screen.getByRole("navigation", { name: "Brain views" }));
  expect(views.getByRole("link", { name: "CLOUD" }).getAttribute("aria-current")).toBe("page");
  await user.click(views.getByRole("link", { name: "REPORT" }));
  expect(await screen.findByText("No report yet.")).toBeTruthy();
  expect(views.getByRole("link", { name: "REPORT" }).getAttribute("aria-current")).toBe("page");
  expect(views.getByRole("link", { name: "CLOUD" }).getAttribute("aria-current")).toBeNull();
  await user.click(views.getByRole("link", { name: "SOURCES" }));
  expect(await screen.findByText("No sources yet.")).toBeTruthy();
  // Inside a Brain the place is still Brains.
  expect(screen.getByRole("link", { name: "BRAINS" }).getAttribute("aria-current")).toBe("page");
});

it("an unknown slug says not found, with a link to Brains", async () => {
  open("/brains/ornek-yok", {
    ...signedIn,
    "GET /api/brains/ornek-yok": [404, { error: "not_found" }],
  });
  expect((await heading()).textContent).toBe("Not found");
  const back = within(screen.getByRole("main")).getByRole("link", { name: "BRAINS" });
  expect(back.getAttribute("href")).toBe("/brains");
});

it("a Brain reply that does not fit the contract is not drawn", async () => {
  const broken = { ...sample.brain, sections: [{ code: "I", name: "Identity" }] };
  open("/brains/ornek-danismanlik", {
    ...signedIn,
    "GET /api/brains/ornek-danismanlik": [200, broken],
  });
  expect(await screen.findByText("The HQ did not answer.")).toBeTruthy();
  expect(screen.queryByText("Identity")).toBeNull();
  expect(screen.queryByText("Örnek Danışmanlık")).toBeNull();
});

async function fillNewBrain(user: ReturnType<typeof open>["user"]) {
  await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
  const dialog = within(await screen.findByRole("dialog", { name: "NEW BRAIN" }));
  await user.type(dialog.getByRole("textbox", { name: "NAME" }), "Örnek Sigorta");
  await user.type(dialog.getByRole("textbox", { name: "SECTOR" }), " Insurance ");
  return dialog;
}

it("New Brain makes the Brain and opens it", async () => {
  const { user, calls } = open("/brains", {
    ...signedIn,
    "POST /api/brains": [201, { brain: sample.created }],
    "GET /api/brains/ornek-sigorta": [200, { ...sample.brain, brain: sample.created }],
  });
  const dialog = await fillNewBrain(user);
  expect(dialog.getByRole("radio", { name: "COMPANY" })).toHaveProperty("checked", true);
  await user.click(dialog.getByRole("button", { name: "Create" }));
  expect((await heading()).textContent).toBe("Örnek Sigorta");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(calls.find((c) => c.call === "POST /api/brains")?.body).toEqual({
    name: "Örnek Sigorta",
    kind: "company",
    sector: "Insurance",
  });
});

it("New Brain says the name is taken, next to the name", async () => {
  const { user } = open("/brains", {
    ...signedIn,
    "POST /api/brains": [409, { error: "slug_taken" }],
  });
  const dialog = await fillNewBrain(user);
  await user.click(dialog.getByRole("radio", { name: "SECTOR BRAIN" }));
  await user.click(dialog.getByRole("button", { name: "Create" }));
  const line = await dialog.findByRole("alert");
  expect(line.textContent).toBe("That name is taken.");
  const name = dialog.getByRole("textbox", { name: "NAME" });
  expect(name.getAttribute("aria-describedby")).toBe(line.id);
  expect(name.getAttribute("aria-invalid")).toBe("true");
  // The dialog stays open over Brains.
  expect(screen.getByRole("heading", { level: 1, hidden: true }).textContent).toBe("Brains");
});

it("New Brain asks for a name before it calls the HQ", async () => {
  const { user, calls } = open("/brains");
  await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByRole("textbox", { name: "NAME" }), "   ");
  await user.click(dialog.getByRole("button", { name: "Create" }));
  expect((await dialog.findByRole("alert")).textContent).toBe("Give it a name.");
  expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
});
