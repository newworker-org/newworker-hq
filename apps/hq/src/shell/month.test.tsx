import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { hang, headingIs, jump, open, signedIn } from "../test/open.js";

const bar = () => within(screen.getByRole("banner"));
/** The month figure: the line in the bar that holds the spend in bold. */
const figure = () =>
  bar()
    .queryByText(/^\$|^<\$/, { selector: "b" })
    ?.closest("p") ?? null;

/** The text without the parts that are hidden one way or the other. */
function textWithout(selector: string): string | undefined {
  const box = figure()?.cloneNode(true) as HTMLElement | undefined;
  for (const hidden of box?.querySelectorAll(selector) ?? []) hidden.remove();
  return box?.textContent ?? undefined;
}
/** What the eye sees: the screen-reader-only words left out. */
const seen = () => textWithout(".sr-only");
/** What a screen reader reads: the parts for the eye only left out. */
const heard = () => textWithout('[aria-hidden="true"]');

describe("the month figure in the top bar", () => {
  it("this month's spend against the cap, as the preview has it, asked once on load", async () => {
    const { count } = open("/brains");
    await headingIs("Brains");
    await waitFor(() => expect(seen()).toBe("$37.59 / $150 · Kas"));
    expect(count("GET /api/month")).toBe(1);
  });

  it("on every page, and moving between pages does not ask again", async () => {
    const { count, user } = open("/brains");
    await waitFor(() => expect(figure()).not.toBeNull());
    await jump(user, "Canlı");
    await headingIs("Live");
    expect(seen()).toBe("$37.59 / $150 · Kas");
    expect(count("GET /api/month")).toBe(1);
  });

  it("no month cap: the spend alone", async () => {
    open("/brains", { ...signedIn, "GET /api/month": [200, { ...sample.month, cap_usd: null }] });
    await waitFor(() => expect(seen()).toBe("$37.59 · Kas"));
  });

  it("a cheap month is never $0.00, and a cap with cents keeps them", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/month": [200, { month: "2026-12", spent_usd: 0.000007, cap_usd: 12.5 }],
    });
    await waitFor(() => expect(seen()).toBe("<$0.01 / $12.50 · Ara"));
  });

  it("before the answer: no figure", async () => {
    open("/brains", { ...signedIn, "GET /api/month": hang });
    await headingIs("Brains");
    expect(figure()).toBeNull();
  });

  it("when the ask fails: no figure, and no alarm", async () => {
    const { count } = open("/live", { ...signedIn, "GET /api/month": [500, { error: "x" }] });
    await waitFor(() => expect(count("GET /api/month")).toBe(1));
    await headingIs("Live");
    expect(figure()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a screen reader hears what the figure means, and a pointer gets the preview's tip", async () => {
    open("/brains");
    await waitFor(() => expect(figure()).not.toBeNull());
    expect(heard()).toBe("Bu ay harcanan: $37.59 / $150, Kas");
    expect(figure()?.getAttribute("title")).toBe(
      "Bu ay tüm Beyinlerde model ve arama maliyeti, ay sınırına karşı.",
    );
  });

  it("hidden on the phone, as in the preview", async () => {
    open("/brains");
    await waitFor(() => expect(figure()).not.toBeNull());
    expect(figure()?.className).toContain("max-desk:hidden");
  });
});
