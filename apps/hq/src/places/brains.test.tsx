import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { hang, heading, headingIs, later, open, type Replies, signedIn } from "../test/open.js";

const h1 = () => screen.getByRole("heading", { level: 1, hidden: true }).textContent;

describe("Brains", () => {
  it("groups the other Brains by state, never lists our own, and does not count archived ones", async () => {
    // The sample meetings are in 2026. In another year the rows would show the year.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 26) });
    open("/brains");
    const table = within(await screen.findByRole("table"));
    const groups = table.getAllByRole("rowgroup").slice(1);
    const names = groups.map((group) =>
      within(group)
        .getAllByRole("row")
        .map((row) => (row.querySelector("a") ?? row)?.textContent),
    );
    expect(names).toEqual([
      ["CUSTOMERS1", "Örnek Lojistik"],
      ["PROSPECTS1", "Örnek Enerji"],
      ["TARGETS2", "Örnek Danışmanlık", "Örnek Yapı"],
      ["SECTOR BRAINS1", "Örnek Sektör"],
    ]);
    expect(table.queryByText(sample.own.name)).toBeNull();
    expect(table.queryByText("Örnek Arşiv")).toBeNull();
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

  it("says so when there is no other Brain", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": [200, { brains: [sample.own] }] });
    expect(await screen.findByText("No Brains yet.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("has its heading while it waits, then says it is loading", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": hang });
    await headingIs("Brains");
    expect(screen.queryByText("Loading.")).toBeNull();
    expect(await screen.findByText("Loading.")).toBeTruthy();
  });

  it("a failure keeps Try again in place, and it asks again", async () => {
    const { user, replies, count } = open("/brains", {
      ...signedIn,
      "GET /api/brains": [500, "no"],
    });
    const again = await screen.findByRole("button", { name: "TRY AGAIN" });
    expect(screen.getByRole("status").textContent).toBe("The HQ did not answer.");
    const slow = later();
    replies["GET /api/brains"] = slow.reply;
    await user.click(again);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Asking again."));
    expect(document.activeElement).toBe(again);
    expect(count("GET /api/brains")).toBe(2);
    slow.answer(200, { brains: sample.brains });
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  it("without a network it says you are offline, not an empty page", async () => {
    const { user, replies } = open("/live");
    await heading();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    delete replies["GET /api/brains"];
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    expect(await screen.findByText("You are offline.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TRY AGAIN" })).toBeTruthy();
    expect(screen.getByRole("banner")).toBeTruthy();
  });
});

describe("one Brain", () => {
  it("a row opens it: name, state, counts, views, the sections in their order, its name in the tab", async () => {
    const { user } = open("/brains");
    await user.click(await screen.findByRole("link", { name: "Örnek Danışmanlık" }));
    await waitFor(() => expect(h1()).toBe("Örnek Danışmanlık"));
    expect(document.title).toBe("Örnek Danışmanlık · HQ");
    expect(screen.getByText("TARGET")).toBeTruthy();
    expect(screen.getByText("11", { selector: "b" }).parentElement?.textContent).toBe("11 claims");
    const sections = within(screen.getByRole("region", { name: "Sections" }));
    expect(sections.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Identity7",
      "Business4",
      "People0",
      "Data0",
      "Pain0",
      "Fit0",
    ]);
    // The colour goes to the stylesheet as data. The page sets no colour itself.
    const marks = sections.getAllByRole("listitem").map((li) => li.querySelector("i"));
    expect(marks.map((i) => i?.getAttribute("data-color"))[0]).toBe("#E8A562");
    expect(marks.every((i) => i?.getAttribute("style") === null)).toBe(true);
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

  it("an unknown slug says not found, with a link to Brains that is not marked current", async () => {
    open("/brains/ornek-yok", {
      ...signedIn,
      "GET /api/brains/ornek-yok": [404, { error: "not_found" }],
    });
    await headingIs("Not found");
    const back = within(screen.getByRole("main")).getByRole("link", { name: "BRAINS" });
    expect(back.getAttribute("href")).toBe("/brains");
    expect(back.getAttribute("aria-current")).toBeNull();
  });

  it("an address that cannot be a slug is not found, and the HQ is not asked", async () => {
    const { calls } = open("/brains/a%2Fb");
    await headingIs("Not found");
    // Only what the frame asks on every page: who is there, and the month for the top bar.
    expect(calls.map((c) => c.call).sort()).toEqual(["GET /api/me", "GET /api/month"]);
  });

  it("a reply that does not fit the contract is not drawn, and Try again asks again", async () => {
    const broken = { ...sample.brain, sections: [{ code: "I", name: "Identity" }] };
    const { user, replies, count } = open("/brains/ornek-danismanlik", {
      ...signedIn,
      "GET /api/brains/ornek-danismanlik": [200, broken],
    });
    expect(await screen.findByText("The HQ did not answer.")).toBeTruthy();
    expect(h1()).toBe("Brain");
    expect(screen.queryByText("Identity")).toBeNull();
    expect(screen.queryByText("Örnek Danışmanlık")).toBeNull();
    replies["GET /api/brains/ornek-danismanlik"] = [200, sample.brain];
    await user.click(screen.getByRole("button", { name: "TRY AGAIN" }));
    await waitFor(() => expect(h1()).toBe("Örnek Danışmanlık"));
    expect(count("GET /api/brains/ornek-danismanlik")).toBe(2);
  });
});

describe("New Brain", () => {
  const made: Replies = {
    ...signedIn,
    "POST /api/brains": [201, { brain: sample.created }],
    "GET /api/brains/ornek-sigorta": [200, { ...sample.brain, brain: sample.created }],
  };
  const posts = (calls: ReturnType<typeof open>["calls"]) =>
    calls.filter((c) => c.call === "POST /api/brains");

  async function fill(user: ReturnType<typeof open>["user"]) {
    await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
    const dialog = within(await screen.findByRole("dialog", { name: "NEW BRAIN" }));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "Örnek Sigorta");
    await user.type(dialog.getByRole("textbox", { name: "SECTOR" }), " Insurance ");
    return dialog;
  }

  it("makes the Brain, asks for the list again, and opens the Brain", async () => {
    const { user, calls, count } = open("/brains", made);
    const dialog = await fill(user);
    expect(dialog.getByRole("radio", { name: "COMPANY" })).toHaveProperty("checked", true);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls).map((c) => c.body)).toEqual([
      { name: "Örnek Sigorta", kind: "company", sector: "Insurance" },
    ]);
    expect(count("GET /api/brains")).toBe(2);
  });

  it("sends the kind that was chosen, and leaves out an empty sector", async () => {
    const { user, calls } = open("/brains", made);
    await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "SECTOR BRAIN" }));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "Örnek Sigorta{Enter}");
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toEqual({ name: "Örnek Sigorta", kind: "sector" });
  });

  it("while it is on its way: one create only, the button says so and keeps the focus, no way out", async () => {
    const slow = later();
    const { user, calls } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    const create = dialog.getByRole("button", { name: "Create" });
    await user.dblClick(create);
    await user.keyboard("{Enter}");
    expect(create.textContent).toBe("Creating");
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(create);
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
    slow.answer(201, { brain: sample.created });
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
  });

  it("a person who has walked away is not pulled to the new Brain", async () => {
    const slow = later();
    const { user, router, count } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    await router.navigate({ to: "/queue" });
    await screen.findByText("Nothing needs you.");
    slow.answer(201, { brain: sample.created });
    await new Promise((done) => setTimeout(done, 50));
    expect(router.state.location.pathname).toBe("/queue");
    expect(h1()).toBe("Queue");
    // The list is marked old all the same: Brains asks again when they come back.
    expect(count("GET /api/brains")).toBe(1);
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
  });

  it("says the name is taken next to the name, until the name is changed", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [409, { error: "slug_taken" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    const line = await dialog.findByRole("alert");
    expect(line.textContent).toBe("That name is taken.");
    const name = dialog.getByRole("textbox", { name: "NAME" });
    expect(name.getAttribute("aria-describedby")).toBe(line.id);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByRole("button", { name: "Create" }).getAttribute("aria-disabled")).toBe(
      "false",
    );
    // The dialog stays open over Brains.
    expect(h1()).toBe("Brains");
    await user.type(name, " 2");
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(name.getAttribute("aria-invalid")).toBe("false");
  });

  it("opens empty again after it was closed with an error in it", async () => {
    const { user } = open("/brains", { ...signedIn, "POST /api/brains": [500, "no"] });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("The HQ did not answer.");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "NEW BRAIN" }));
    const again = within(await screen.findByRole("dialog"));
    expect(again.queryByRole("alert")).toBeNull();
    expect(again.getByRole("textbox", { name: "NAME" })).toHaveProperty("value", "");
  });

  it.each([
    [[400, { error: "bad_request" }], "The HQ did not take that. Check the name and the sector."],
    [[500, { error: "boom" }], "The HQ did not answer."],
    [[404, { error: "not_found" }], "The HQ did not answer."],
  ] as const)("a refusal %j says: %s", async (reply, words) => {
    const { user } = open("/brains", { ...signedIn, "POST /api/brains": reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(words);
    expect(dialog.getByRole("textbox", { name: "NAME" })).toHaveProperty("value", "Örnek Sigorta");
  });

  it("a 201 that cannot be read says it was made, and offers Brains instead of a second create", async () => {
    const { user, count } = open("/brains", { ...signedIn, "POST /api/brains": [201, "<html>"] });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "It was made, but the HQ's answer could not be read.",
    );
    expect(dialog.queryByRole("button", { name: "Create" })).toBeNull();
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
    await user.click(dialog.getByRole("link", { name: "BRAINS" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h1()).toBe("Brains");
  });

  it("a 401 on create leads to the sign-in screen, not to 'did not answer'", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [401, { error: "not_signed_in" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("The HQ did not answer.")).toBeNull();
  });

  it("asks for a name before it calls the HQ", async () => {
    const { user, calls } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "   ");
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Give it a name.");
    expect(posts(calls)).toHaveLength(0);
  });
});
