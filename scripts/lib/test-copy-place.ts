// Where the test copy's app stands: infra/test/address.yaml, read and checked.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { z } from "zod";
import { REPO_ROOT } from "./config.js";

export type Place = {
  zone: string;
  host: string;
  mailFrom: string;
  /** False: the small version, for an account without Workers Paid (infra/test/small.ts). */
  container: boolean;
  ourSide: "closed" | "open";
};

const name = z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
const file = z
  .strictObject({
    zone: name,
    host: name,
    mail_name: z.string().regex(/^[a-z0-9-]+$/),
    container: z.boolean(),
    our_side: z.enum(["closed", "open"]),
  })
  .refine((p) => p.container || p.our_side === "closed", "our side needs the container")
  .refine((p) => p.host.endsWith(`.${p.zone}`), "the host is a name below the zone");

export function readPlace(path = join(REPO_ROOT, "infra", "test", "address.yaml")): Place {
  const read = file.safeParse(load(readFileSync(path, "utf8")));
  if (!read.success)
    throw new Error(
      `infra/test/address.yaml: ${read.error.issues.map((i) => i.message).join(", ")}`,
    );
  const { zone, host, mail_name: mailName, container, our_side: ourSide } = read.data;
  // Never from the zone itself: a mail rule for it would also be the office mail's.
  return { zone, host, mailFrom: `${mailName}@${host}`, container, ourSide };
}
