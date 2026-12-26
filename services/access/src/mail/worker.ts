// The sender of the test copy: its container has no key that could send. It hands each mail to the Worker in front of it
// (MAIL_URL, infra/test/mail-out.ts), which knows the sending address.

import { MAIL_TIMEOUT_MS, MailError } from "./resend.js";
import type { Mail } from "./types.js";

export function workerMail(
  url: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = MAIL_TIMEOUT_MS,
): Mail {
  return {
    async send(to, subject, text) {
      let res: Response;
      try {
        res = await fetcher(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ to, subject, text }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new MailError("The Worker that sends the mails could not be reached.");
      }
      await res.body?.cancel().catch(() => undefined);
      if (!res.ok) throw new MailError(`The mail was not sent: status ${res.status}.`);
    },
  };
}
