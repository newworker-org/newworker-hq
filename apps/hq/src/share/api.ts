// The prospect's page asks for two things, and nothing else. No cookie goes with either call:
// the page is open to whoever holds the address and the code.

import { prospectPage, SHARE_CODE_HEADER, unlockReply } from "@hq/contracts";
import type { z } from "zod";

export type ProspectPage = z.infer<typeof prospectPage>;

export type Refusal = "wrong_code" | "locked" | "closed" | "too_many" | "offline" | "failed";

export class ShareError extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

async function ask(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, credentials: "omit" });
  } catch {
    throw new ShareError("offline");
  }
  if (res.ok) {
    try {
      return await res.json();
    } catch {
      throw new ShareError("failed");
    }
  }
  if (res.status === 403) throw new ShareError("wrong_code");
  if (res.status === 423) throw new ShareError("locked");
  // 410 link_closed (F11.3): the right code on a link that has closed. 404: no such link, or a wrong code on a closed one.
  if (res.status === 404 || res.status === 410) throw new ShareError("closed");
  if (res.status === 429) throw new ShareError("too_many");
  throw new ShareError("failed");
}

const path = (token: string, rest: string) => `/api/p/${encodeURIComponent(token)}/${rest}`;

export async function unlock(token: string, code: string): Promise<void> {
  const body = await ask(path(token, "unlock"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!unlockReply.safeParse(body).success) throw new ShareError("failed");
}

export async function page(token: string, code: string) {
  const body = await ask(path(token, "page"), { headers: { [SHARE_CODE_HEADER]: code } });
  const parsed = prospectPage.safeParse(body);
  if (!parsed.success) throw new ShareError("failed");
  return parsed.data;
}
