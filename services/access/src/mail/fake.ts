import type { Mail } from "./types.js";

export type SentMail = { to: string; subject: string; text: string };

/** For tests: keeps every mail in memory and sends nothing. */
export class FakeMail implements Mail {
  readonly sent: SentMail[] = [];

  async send(to: string, subject: string, text: string): Promise<void> {
    this.sent.push({ to, subject, text });
  }
}

/**
 * For a laptop and for a copy with no key: sends nothing, and says only that a mail was held.
 * The line never holds the address, the subject or the text.
 */
export function heldMail(log: (line: string) => void, why = "no key"): Mail {
  return {
    async send(): Promise<void> {
      log(`mail held: ${why}`);
    },
  };
}
