import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { hang, headingIs, open, signedIn } from "../test/open.js";

const bar = () => within(screen.getByRole("banner"));
/** The month figure: the line in the bar that holds the spend in bold. */
const figure = () =>
  bar()
    .queryByText(/^\$|^<\$/, { selector: "b" })
    ?.closest("p") ?? null;

describe("the month figure in the top bar", () => {
  it("this month's spend against the cap, as the preview has it, asked once on load", async () => {
    const { count } = open("/brains");
    await headingIs("Brains");
    await waitFor(() => expect(figure()?.textContent).toBe("$37.59 of $150 · Nov"));
    expect(count("GET /api/month")).toBe(1);
  });

  it("on every page, and moving between pages does not ask again", async () => {
    const { count, user } = open("/brains");
    await waitFor(() => expect(figure()).not.toBeNull());
    await user.click(bar().getByRole("link", { name: "QUEUE" }));
    await headingIs("Queue");
    expect(figure()?.textContent).toBe("$37.59 of $150 · Nov");
    expect(count("GET /api/month")).toBe(1);
  });

  it("no month cap: the spend alone", async () => {
    open("/brains", { ...signedIn, "GET /api/month": [200, { ...sample.month, cap_usd: null }] });
    await waitFor(() => expect(figure()?.textContent).toBe("$37.59 · Nov"));
  });

  it("a cheap month is never $0.00, and a cap with cents keeps them", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/month": [200, { month: "2026-12", spent_usd: 0.000007, cap_usd: 12.5 }],
    });
    await waitFor(() => expect(figure()?.textContent).toBe("<$0.01 of $12.50 · Dec"));
  });

  it("before the answer: no figure", async () => {
    open("/brains", { ...signedIn, "GET /api/month": hang });
    await headingIs("Brains");
    expect(figure()).toBeNull();
  });

  it("when the ask fails: no figure, and no alarm", async () => {
    const { count } = open("/queue", { ...signedIn, "GET /api/month": [500, { error: "x" }] });
    await waitFor(() => expect(count("GET /api/month")).toBe(1));
    await headingIs("Queue");
    expect(figure()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hidden on the phone, as in the preview", async () => {
    open("/brains");
    await waitFor(() => expect(figure()).not.toBeNull());
    expect(figure()?.className).toContain("max-desk:hidden");
  });
});
