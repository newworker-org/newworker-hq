// The way out for the app's mails: a sign-in code, an invitation. The container asks MAIL_URL, an address that leads only
// here (keep.ts), and this Worker sends through its send_email binding. So the container holds no key that could send, and
// the sender is always the one of address.yaml.

import { z } from "zod";

export type MailEnv = {
  MAIL_FROM?: string;
  /**
   * The one mailbox that gets mails. Without Workers Paid Cloudflare sends only to addresses that were confirmed in the
   * account, and name+kerem@… would be one of its own. So a mail to any name+word@… goes to this address, and a mail to
   * somebody else is not sent.
   */
  MAIL_ONLY_TO?: string;
  MAIL?: {
    send(mail: {
      from: { email: string; name: string };
      to: string;
      subject: string;
      text: string;
    }): Promise<unknown>;
  };
};
/** One line. A line break in it could start a new header of the mail. */
const line = z.string().regex(/^\P{Cc}+$/u);
/** The shape of services/access/src/mail/worker.ts. */
const mail = z.strictObject({
  to: line.min(3).max(320),
  subject: line.min(1).max(200),
  text: z.string().min(1).max(5000),
});

/** name+word@place is the mailbox name@place. */
const mailbox = (address: string) => address.toLowerCase().replace(/\+[^@]*(?=@[^@]*$)/, "");

export async function mailOut(request: Request, env: MailEnv): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const asked = mail.safeParse(await request.json().catch(() => null));
  if (!asked.success) return new Response(null, { status: 400 });
  if (!env.MAIL || !env.MAIL_FROM) return new Response(null, { status: 503 });
  const only = env.MAIL_ONLY_TO;
  if (only && mailbox(only) !== mailbox(asked.data.to)) {
    console.log("mail not sent: it is not for the one mailbox of the small version");
    return new Response(null, { status: 403 });
  }
  const to = only || asked.data.to;
  try {
    await env.MAIL.send({ from: { email: env.MAIL_FROM, name: "newworker" }, ...asked.data, to });
    return new Response(null, { status: 202 });
  } catch (cause) {
    // Its name for the fault, such as E_SENDER_NOT_VERIFIED. Its words may hold the address.
    const code = (cause as { code?: unknown } | null)?.code;
    console.log(`mail not sent: ${typeof code === "string" ? code.slice(0, 60) : "no name"}`);
    return new Response(null, { status: 502 });
  }
}
