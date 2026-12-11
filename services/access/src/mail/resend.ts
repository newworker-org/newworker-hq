// The real sender: Resend over HTTPS (POST https://api.resend.com/emails, read 2026-12-11 at
// resend.com/docs/api-reference/emails/send-email). Plain fetch, no SDK, so it runs on a Worker.
// Why Resend: one request, a bearer key, plain JSON, and a domain checked by DNS records that
// can be added in Cloudflare.

import type { Mail } from "./types.js";

export const RESEND_URL = "https://api.resend.com/emails";

export class MailError extends Error {
  override name = "MailError";
}

export function resendMail(key: string, from: string, fetcher: typeof fetch = fetch): Mail {
  return {
    async send(to, subject, text) {
      let res: Response;
      try {
        res = await fetcher(RESEND_URL, {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify({ from, to: [to], subject, text }),
        });
      } catch {
        // The cause may carry the request; say only that the call failed.
        throw new MailError("The mail service could not be reached.");
      }
      if (!res.ok) {
        // Never the key, never the answer's body (it can echo the address).
        throw new MailError(`The mail service refused the mail: status ${res.status}.`);
      }
    },
  };
}
