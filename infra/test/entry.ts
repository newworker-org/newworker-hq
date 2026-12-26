// What Cloudflare runs: the Worker's handler, the object that owns the container, and the way out for its mails.
// "cloudflare:workers" exists only there, so what can be tried on a machine stands in the files beside this one.

import { WorkerEntrypoint } from "cloudflare:workers";
import { type MailEnv, mailOut } from "./mail-out.js";

export { default, TestCopy } from "./host.js";

export class MailOut extends WorkerEntrypoint<MailEnv> {
  override fetch(request: Request): Promise<Response> {
    return mailOut(request, this.env);
  }
}
