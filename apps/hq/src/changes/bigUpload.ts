// A new version of a file over 50 MB: the one-call upload cannot take it, so it goes by the parts road the Ekle
// panel uses (start with `replaces`, the parts one after another, finish). The parts are sent in order, one at a time:
// this is a rare act on one file, and the queue of the Ekle panel is for many.

import { UPLOAD_PART_BYTES } from "@hq/contracts";
import { ApiFailure, api } from "../api/client.js";
import { hashSource } from "../upload/hashing.js";

export type Parts = { id: string } | { skipped: "seen"; recordId: string };

/** Hash, start with `replaces`, send every part, finish. Throws what the calls throw. */
export async function replaceInParts(
  slug: string,
  recordId: string,
  file: File,
  progress?: (partsDone: number, parts: number) => void,
): Promise<Parts> {
  const sha256 = await hashSource({ kind: "blob", blob: file });
  const started = await api.startUpload(slug, {
    batch_id: crypto.randomUUID(),
    name: file.name,
    path: "",
    bytes: file.size,
    last_modified: file.lastModified,
    sha256,
    replaces: recordId,
  });
  if ("skipped" in started) return { skipped: "seen", recordId: started.record_id };
  const upload = started.upload;
  const size = upload.part_bytes ?? UPLOAD_PART_BYTES;
  const total = upload.parts ?? Math.max(1, Math.ceil(file.size / size));
  const done = new Set(upload.done);
  const send = async (n: number) => {
    await api.sendPart(
      slug,
      upload.id,
      n,
      file.slice((n - 1) * size, Math.min(n * size, file.size)),
    );
    done.add(n);
    progress?.(done.size, total);
  };
  for (let n = 1; n <= total; n++) if (!done.has(n)) await send(n);
  for (let again = 0; ; again++) {
    try {
      const reply = await api.finishUpload(slug, upload.id);
      return "skipped" in reply ? { skipped: "seen", recordId: reply.record_id } : { id: reply.id };
    } catch (error) {
      // Parts the Brain did not take: send those, then finish again (a few times at most).
      if (error instanceof ApiFailure && error.code === "parts_missing" && again < 3) {
        for (const n of error.missing ?? []) await send(n);
        continue;
      }
      throw error;
    }
  }
}
