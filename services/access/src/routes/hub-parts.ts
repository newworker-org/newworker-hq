// What the customer's door to the hub (hub.ts) and ours (hub-ours.ts) share.

import type { Download } from "../data/hub/files.js";
import type { Platform } from "../platform/types.js";

/** The number of a thing in an address ("asama-8" is /stages/8), or null when it cannot be one. */
export const numberIn = (text: string) => (/^[1-9][0-9]{0,8}$/.test(text) ? Number(text) : null);

/** A file's name for a header (RFC 5987): only letters no header can stumble over. */
const encoded = (name: string) =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The bytes of a file as an answer, or null when the store has none. `looks`: only the headers were asked for. */
export async function sendFile(
  platform: Platform,
  file: Download,
  looks: boolean,
): Promise<Response | null> {
  const kept = await platform.files.open?.(file.storage_key);
  if (!kept) {
    platform.log(`hub: file ${file.id} has no bytes in the store`);
    return null;
  }
  if (looks) await kept.body.cancel();
  // Never a page of ours: a download, of a type no browser guesses, that could run nothing even when opened.
  return new Response(looks ? null : kept.body, {
    headers: {
      "content-type": file.type,
      "content-length": String(kept.bytes),
      "content-disposition": `attachment; filename*=UTF-8''${encoded(file.name)}`,
      "content-security-policy": "sandbox; default-src 'none'",
    },
  });
}
