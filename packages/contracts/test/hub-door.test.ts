// The sign-in of a customer's person, with or without a Brain, and our side's presses for it.
import { describe, expect, it } from "vitest";
import { customerPlaceReply, customerSignInReply, hubInviteBody } from "../src/index.js";

const brain = { slug: "ornek-yapi", name: "Örnek Yapı" };

describe("where a customer's person is signed in", () => {
  it("is today's answer for a person with a Brain, and the hub is one word more", () => {
    const today = { brain, role: "member" };
    expect(customerPlaceReply.parse(today)).toEqual(today);
    expect(customerPlaceReply.parse({ ...today, hub: true })).toEqual({ ...today, hub: true });
    // Today's sign-in page reads both.
    expect(customerSignInReply.parse({ ...today, hub: true })).toEqual(today);
  });
  it("without a Brain only the hub can be there", () => {
    const only = { brain: null, role: null, hub: true };
    expect(customerPlaceReply.parse(only)).toEqual(only);
    expect(customerPlaceReply.safeParse({ brain: null, role: null }).success).toBe(false);
    expect(customerPlaceReply.safeParse({ brain: null, role: "member", hub: true }).success).toBe(
      false,
    );
  });
});

it("an invitation opens at least one side and names no address", () => {
  const person_id = "00000000-0000-4000-8000-000000000001";
  expect(hubInviteBody.safeParse({ person_id, hub: true, panel: false }).success).toBe(true);
  expect(hubInviteBody.safeParse({ person_id, hub: false, panel: false }).success).toBe(false);
  expect(
    hubInviteBody.safeParse({ person_id, hub: true, panel: false, email: "a@ornek.example" })
      .success,
  ).toBe(false);
});
