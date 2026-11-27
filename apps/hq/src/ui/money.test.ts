import { expect, it } from "vitest";
import { cap, spent, stepCost } from "./money.js";

it("a step's cost: nothing when free, its own digits under a cent, cents from a cent up", () => {
  expect(stepCost(0)).toBe("");
  expect(stepCost(0.000007)).toBe("$0.000007");
  expect(stepCost(0.00125)).toBe("$0.00125");
  expect(stepCost(0.0000004)).toBe("<$0.000001");
  expect(stepCost(0.01)).toBe("$0.01");
  expect(stepCost(0.4249)).toBe("$0.42");
  expect(stepCost(11.8)).toBe("$11.80");
});

it("the month's spend: cents, and a spend under half a cent is never $0.00", () => {
  expect(spent(0)).toBe("$0.00");
  expect(spent(0.000007)).toBe("<$0.01");
  expect(spent(0.005)).toBe("$0.01");
  expect(spent(37.59)).toBe("$37.59");
  expect(spent(1234.5)).toBe("$1234.50");
});

it("a cap as the preview writes it", () => {
  expect(cap(150)).toBe("$150");
  expect(cap(12.5)).toBe("$12.50");
  expect(cap(0)).toBe("$0");
});
