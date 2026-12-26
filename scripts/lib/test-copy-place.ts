// Where the test copy's app stands: infra/test/address.yaml, read and checked.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { z } from "zod";
import { REPO_ROOT } from "./config.js";

export type Place = { zone: string; host: string; mailFrom: string; ourSide: "closed" | "open" };

const name = z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
const file = z
  .strictObject({
    zone: name,
    host: name,
    mail_from: z.string().regex(/^[a-z0-9.-]+@[a-z0-9.-]+$/),
    our_side: z.enum(["closed", "open"]),
  })
  .refine((p) => p.host.endsWith(`.${p.zone}`), "the host is a name below the zone")
  // A mail rule of the zone itself would also be the office mail's.
  .refine((p) => p.mail_from.split("@")[1] === p.host, "mails come from the host, never the zone");

export function readPlace(path = join(REPO_ROOT, "infra", "test", "address.yaml")): Place {
  const read = file.safeParse(load(readFileSync(path, "utf8")));
  if (!read.success)
    throw new Error(
      `infra/test/address.yaml: ${read.error.issues.map((i) => i.message).join(", ")}`,
    );
  const { zone, host, mail_from: mailFrom, our_side: ourSide } = read.data;
  return { zone, host, mailFrom, ourSide };
}
