// One plain request to the open web, for the page reader. It looks the host up, and dials the very addresses it looked
// at, so a name can't point somewhere else a moment later. Nothing private and nothing on this machine is ever reached.
// It follows nothing: where an answer leads is the reader's to decide. Node only.

import { lookup } from "node:dns/promises";
import { type IncomingHttpHeaders, request as plain } from "node:http";
import { request as secure } from "node:https";
import { connect, type Socket } from "node:net";
import type { Readable } from "node:stream";
import { connect as wrap } from "node:tls";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { publicAddress } from "../identity/guard-node.js";

export type Found = { address: string; family: number };
export type Line = {
  find?: (host: string) => Promise<Found[]>;
  /** Opens the line to one of the addresses. A test dials its own machine here. */
  dial?: (addresses: Found[], port: number) => Socket;
};
/** `cut`: there was more than `maxBytes`, counted after it was unpacked. */
export type Got = { status: number; headers: IncomingHttpHeaders; body: Buffer; cut: boolean };

/** The host has an address that is not on the public internet. */
export class NotPublic extends Error {}

const findAll = (host: string) => lookup(host, { all: true, verbatim: false });
/** The first address that answers, of those already looked at: no second look-up. */
export const dialAny = (addresses: Found[], port: number): Socket =>
  connect({
    // A name and no number: given a number, node asks no look-up and tries that one address only.
    ...{ host: "looked-up.invalid", port, autoSelectFamily: addresses.length > 1 },
    lookup: (_host, options, answer) => {
      if (options.all) answer(null, addresses);
      else answer(null, addresses[0]?.address as string, addresses[0]?.family);
    },
  });

const UNPACK = { gzip: createGunzip, "x-gzip": createGunzip, br: createBrotliDecompress };
const unpacked = (answer: Readable, how: string | undefined): Readable => {
  const packed = how?.trim().toLowerCase() ?? "";
  if (packed === "" || packed === "identity") return answer;
  const open = packed === "deflate" ? createInflate : UNPACK[packed as keyof typeof UNPACK];
  if (!open) throw new Error("packed in a way we don't know");
  const out = open();
  answer.on("error", (cause) => out.destroy(cause));
  return answer.pipe(out);
};

type Asked = Line & {
  headers: Record<string, string>;
  /** How much is taken of an answer that says this of itself. */
  maxBytes: (headers: IncomingHttpHeaders) => number;
  signal: AbortSignal;
};
export async function get(url: URL, o: Asked): Promise<Got> {
  const addresses = await (o.find ?? findAll)(url.hostname);
  if (!addresses.every((a) => publicAddress(a.address))) throw new NotPublic();
  if (addresses.length === 0) throw new Error("no address");
  o.signal.throwIfAborted();
  const isSecure = url.protocol === "https:";
  const dial = () => (o.dial ?? dialAny)(addresses, isSecure ? 443 : 80);
  const answer = await new Promise<
    Readable & { statusCode?: number; headers: IncomingHttpHeaders }
  >((done, fail) => {
    const asked = (isSecure ? secure : plain)(
      url,
      {
        signal: o.signal,
        headers: {
          // Named here: with a connection of our own, node would write the port behind the name.
          ...{ host: url.host, ...o.headers },
          ...{ "accept-encoding": "gzip, br, deflate", connection: "close" },
        },
        createConnection: () =>
          isSecure ? wrap({ socket: dial(), servername: url.hostname }) : dial(),
      },
      done,
    );
    asked.on("error", fail);
    asked.end();
  });
  const maxBytes = o.maxBytes(answer.headers);
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const part of unpacked(answer, answer.headers["content-encoding"])) {
      parts.push(part);
      size += part.length;
      if (size > maxBytes) break;
    }
  } finally {
    answer.destroy();
  }
  return {
    ...{ status: answer.statusCode ?? 0, headers: answer.headers },
    ...{ body: Buffer.concat(parts).subarray(0, maxBytes), cut: size > maxBytes },
  };
}
