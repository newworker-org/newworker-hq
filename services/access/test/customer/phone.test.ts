import { describe, expect, it } from "vitest";
import { write } from "../../src/customer/html.js";
import { withPhones } from "../../src/customer/phone.js";

const html = (text: string) => write(withPhones(text));
describe("a phone number in a sentence", () => {
  it.each([
    ["0212 000 00 01", "+902120000001"],
    ["0(212) 000 00 01", "+902120000001"],
    ["(0212) 000 00 01", "+902120000001"],
    ["02120000001", "+902120000001"],
    ["+90 212 000 00 01", "+902120000001"],
    ["0850 000 00 01", "+908500000001"],
    ["444 0 001", "4440001"],
  ])("%s can be tapped", (number, to) => {
    expect(html(`Önce ${number}’i arayın.`)).toBe(
      `Önce <a href="tel:${to}">${number}</a>’i arayın.`,
    );
  });

  it("two of them are two links", () => {
    expect(html("0212 000 00 01, 0212 000 00 02").match(/tel:/g)).toHaveLength(2);
  });

  it.each([
    ["a long number of a register", "0212000000100002"],
    ["an account", "TR00 0006 2000 0001 0000 0000 01"],
    ["a day and an hour", "01.12.2026 10:30"],
    ["money", "4.440.001 TL"],
    ["words alone", "Santrali arayın."],
  ])("%s is none", (_, text) => {
    expect(html(text)).toBe(text);
  });

  it("the words around it stay escaped", () => {
    expect(html("<b>0212 000 00 01")).toBe(
      '&lt;b&gt;<a href="tel:+902120000001">0212 000 00 01</a>',
    );
  });
});
