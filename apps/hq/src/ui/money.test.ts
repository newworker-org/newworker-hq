import { expect, it } from "vitest";
import { cap, fixed, spent, stepCost } from "./money.js";

it("rounds the decimal the service sent, half up, not the browser's nearest number", () => {
  // toFixed(2) gives 1.00, 0.28, 2.67, 10.23 and 0.01 for these.
  expect(fixed(1.005, 2)).toBe("1.01");
  expect(fixed(0.285, 2)).toBe("0.29");
  expect(fixed(2.675, 2)).toBe("2.68");
  expect(fixed(10.235, 2)).toBe("10.24");
  expect(fixed(0.015, 2)).toBe("0.02");
  expect(fixed(37.585, 2)).toBe("37.59");
  expect(fixed(1.004999, 2)).toBe("1.00");
  expect(fixed(0, 2)).toBe("0.00");
  expect(fixed(0.0000065, 6)).toBe("0.000007");
  expect(fixed(1234567.891, 2)).toBe("1234567.89");
  expect(fixed(149.995, 0)).toBe("150");
});

it("a step's cost: nothing when free, its own digits under a cent, cents from a cent up", () => {
  expect(stepCost(0)).toBe("");
  expect(stepCost(0.000007)).toBe("$0.000007");
  expect(stepCost(0.00125)).toBe("$0.00125");
  expect(stepCost(0.0000004)).toBe("<$0.000001");
  expect(stepCost(0.01)).toBe("$0.01");
  expect(stepCost(0.4249)).toBe("$0.42");
  expect(stepCost(0.285)).toBe("$0.29");
  expect(stepCost(11.8)).toBe("$11.80");
});

it("the month's spend: cents, half up, and a spend under half a cent is never $0.00", () => {
  expect(spent(0)).toBe("$0.00");
  expect(spent(0.000007)).toBe("<$0.01");
  expect(spent(0.005)).toBe("$0.01");
  expect(spent(1.005)).toBe("$1.01");
  expect(spent(37.59)).toBe("$37.59");
  expect(spent(149.994)).toBe("$149.99");
  expect(spent(149.995)).toBe("$150.00");
  expect(spent(1234.5)).toBe("$1234.50");
});

it("a cap as the preview writes it, rounded the same way", () => {
  expect(cap(150)).toBe("$150");
  expect(cap(150.001)).toBe("$150");
  expect(cap(12.5)).toBe("$12.50");
  expect(cap(12.005)).toBe("$12.01");
  expect(cap(0)).toBe("$0");
});
