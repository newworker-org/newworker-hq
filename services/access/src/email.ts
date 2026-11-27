// The one written form of an e-mail address (docs/contracts/data.md, rule 12, and the database
// check person_email_normal): A to Z in small letters, every other letter kept as it is, and no
// space, tab or line break anywhere. An address with one of those is refused, never cleaned.
// The same six signs as the database check: space, tab, line feed, carriage return, form feed
// and vertical tab.

const SPACING = /[ \t\n\r\f\v]/;

/** The address in its one form, or null when it cannot be one (empty, or with spacing in it). */
export function normalEmail(email: string): string | null {
  if (email === "" || SPACING.test(email)) return null;
  return email.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
}
