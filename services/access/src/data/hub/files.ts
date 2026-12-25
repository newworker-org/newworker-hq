// A customer's file (docs/contracts/data.md, "The hub"). It comes in two calls: "add_file" says what is coming (acts.ts),
// then the bytes. They go into HQ's own file store, are read back and compared with what was announced, and only then does
// the database make the file. Whatever breaks on the way leaves no file, and no bytes.

import type { Platform } from "../../platform/types.js";
import { WrongLength } from "../../platform/types.js";
import type { Tx } from "../tx.js";
import { HubRefused } from "./acts.js";
import { type HubTx, NotOpen } from "./tx.js";

export type Download = { id: string; name: string; type: string; storage_key: string };

/** A file this customer is shown, by its number. We also get one that waits to be shown. */
export async function download(tx: HubTx, no: number): Promise<Download | null> {
  const rows = await tx.query<Download>(
    "select id, name, type, storage_key from hub_file where no = $1 and (shown or $2)",
    [no, tx.side === "ours"],
  );
  return rows[0] ?? null;
}

/** Runs one piece of work in the hub for the person who sends. */
type InHub = <T>(run: (tx: Tx) => Promise<T>) => Promise<T>;
type Sent = {
  id: string;
  body: ReadableStream<Uint8Array> | null;
  length: string | undefined;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Lets `bytes` bytes through, and ends what is longer at once: nobody fills the store with a file we did not expect. */
function atMost(bytes: number) {
  let seen = 0;
  let ended = false;
  return {
    /** The sender gave another number of bytes than announced. */
    wrong: () => seen > bytes || (ended && seen !== bytes),
    stream: new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > bytes) controller.error(new WrongLength());
        else controller.enqueue(chunk);
      },
      flush() {
        ended = true;
      },
    }),
  };
}

/** The bytes of an announced file. Answers the number the file has from now on. */
export async function keep(platform: Platform, inHub: InHub, sent: Sent): Promise<number> {
  const { files, crypto, log } = platform;
  const told = await inHub(async (tx) => {
    if (!UUID.test(sent.id)) return null;
    // The row rules show a sign-in its own announcements only. The last word on the hour has hub_upload_done().
    const rows = await tx.query<{ customer_id: string; bytes: number; sha256: string }>(
      "select customer_id, bytes, sha256 from hub_upload where id = $1 and at > now() - interval '1 hour'",
      [sent.id],
    );
    return rows[0] ?? null;
  });
  if (told === null) throw new HubRefused("not_found");
  if (sent.body === null || (sent.length !== undefined && Number(sent.length) !== told.bytes)) {
    throw new HubRefused("bad_request");
  }
  if (!files.open) throw new Error("This file store cannot read a file back.");

  // A key of its own for every try: of two sendings at once, the one that comes too late takes away its own bytes only.
  const key = `${told.customer_id}/hub/${sent.id}/${globalThis.crypto.randomUUID()}`;
  const away = () =>
    files.remove(key).catch(() => log(`hub: the bytes of upload ${sent.id} were not taken away`));

  const counted = atMost(told.bytes);
  try {
    await files.put(key, sent.body.pipeThrough(counted.stream), told.bytes);
  } catch (cause) {
    // The store kept nothing: the bytes were not the ones announced, the sender went away, or the store has a fault.
    if (counted.wrong()) throw new HubRefused("bad_request");
    throw cause;
  }

  try {
    // Read back from the store: what is compared is what a download will give.
    const kept = await files.open(key);
    if (!kept || (await crypto.sha256Stream(kept.body)) !== told.sha256) {
      throw new HubRefused("bad_request");
    }
  } catch (cause) {
    await away();
    throw cause;
  }

  try {
    const no = await inHub(async (tx) => {
      const rows = await tx.query<{ no: number | null }>("select hub_upload_done($1, $2) as no", [
        sent.id,
        key,
      ]);
      return rows[0]?.no ?? null;
    });
    if (no === null) throw new HubRefused("not_found");
    return no;
  } catch (cause) {
    if (sureNotMade(cause)) await away();
    else log(`hub: upload ${sent.id} broke off, its bytes may lie in the store without a file`);
    throw cause;
  }
}

/**
 * Whether the file certainly was not made. When the connection is lost at the very end, nobody knows: bytes without a
 * file harm no one, a file without its bytes does.
 */
function sureNotMade(cause: unknown): boolean {
  if (cause instanceof HubRefused || cause instanceof NotOpen) return true;
  const code = (cause as { code?: string } | null)?.code ?? "";
  return /^\d[0-9A-Z]{4}$/.test(code) && !/^(08|57)/.test(code);
}
