// Phone numbers in a sentence, so that a phone can call them with one tap. Pure.

import { html, type Part } from "./html.js";

/** A Turkish number as people write it: 0212 000 00 00, 0(212) 000 00 00, +90 212 000 00 00, 444 0 000. No part of a longer one. */
const PHONE =
  /(?<![\d.,])(?<!\d )(?:(?:\+90[ .-]?|0)\(?[2-9]\d{2}\)?|\(0[2-9]\d{2}\))[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?! ?\d)|(?<![\d.,])(?<!\d )444 ?\d ?\d{3}(?! ?\d)/g;

const callable = (number: string) => {
  const digits = number.replace(/\D/g, "");
  return digits.startsWith("444") ? digits : `+90${digits.slice(-10)}`;
};

/** The text with every phone number as a link that calls it. */
export function withPhones(text: string): Part {
  const parts: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(PHONE)) {
    parts.push(text.slice(at, m.index), html`<a href="tel:${callable(m[0])}">${m[0]}</a>`);
    at = m.index + m[0].length;
  }
  return [...parts, text.slice(at)];
}
