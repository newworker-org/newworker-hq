import type { Mail } from "./types.js";

export type SentMail = { to: string; subject: string; text: string };

/** For tests: keeps every mail in memory and sends nothing. */
export class FakeMail implements Mail {
  readonly sent: SentMail[] = [];

  async send(to: string, subject: string, text: string): Promise<void> {
    this.sent.push({ to, subject, text });
  }
}

/** Thrown by the held sender: the mail was not sent. The message holds no address, subject or text. */
export class MailHeld extends Error {
  override name = "MailHeld";
  constructor(why: string) {
    super(`The mail was not sent: ${why}.`);
  }
}

/**
 * For a laptop and for a copy with no key: sends nothing, logs only "mail held: <why>" (never the address,
 * the subject or the text), and throws MailHeld, so a caller can tell the inviter the mail did not go out.
 */
export function heldMail(log: (line: string) => void, why = "no key"): Mail {
  return {
    async send(): Promise<void> {
      log(`mail held: ${why}`);
      throw new MailHeld(why);
    },
  };
}
