// The one written form of an e-mail address (docs/contracts/data.md, rule 12, and the database
// check person_email_normal): A to Z in small letters, every other letter kept as it is, and no
// space, tab or line break anywhere. An address with one of those is refused, never cleaned.
// The same six signs as the database check: space, tab, line feed, carriage return, form feed
// and vertical tab. A zero byte is refused too: PostgreSQL cannot keep one in a text at all, so
// looking such an address up would fail in the database (a 500) instead of finding nobody.

const SPACING = /[ \t\n\r\f\v]/;
const ZERO_BYTE = String.fromCharCode(0);

/**
 * The address in its one form, or null when it cannot be one: empty, with spacing in it, or
 * with a zero byte in it.
 */
export function normalEmail(email: string): string | null {
  if (email === "" || SPACING.test(email) || email.includes(ZERO_BYTE)) return null;
  return email.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
}
