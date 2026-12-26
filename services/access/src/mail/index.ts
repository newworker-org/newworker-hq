import type { MailSettings } from "../settings.js";
import { heldMail } from "./fake.js";
import { resendMail } from "./resend.js";
import type { Mail } from "./types.js";
import { workerMail } from "./worker.js";

export { codeMail } from "./code.js";
export { FakeMail, heldMail, MailHeld } from "./fake.js";
export { invitationMail } from "./invitation.js";
export { MailError, resendMail } from "./resend.js";
export type { Mail } from "./types.js";
export { workerMail } from "./worker.js";

/**
 * The rule: with MAIL_URL, the Worker in front sends. With a key and a sending address, the real sender. Without either, a sender that
 * sends nothing, throws MailHeld and logs "mail held: <why>", never an address or a text. The service starts
 * either way.
 */
export function mailFromSettings(
  settings: MailSettings,
  log: (line: string) => void,
  fetcher?: typeof fetch,
): Mail {
  if (settings.url !== undefined) return workerMail(settings.url, fetcher);
  if (settings.apiKey === null || settings.from === null) {
    return heldMail(log, settings.missing ?? "no key");
  }
  return resendMail(settings.apiKey, settings.from, fetcher);
}
