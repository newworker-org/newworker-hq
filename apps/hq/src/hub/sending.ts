// The files a person chose to send. They are kept outside the window: it can be closed while they go, and it shows where
// they are when it opens again. A file is told to the service first (name, size, hash), then its bytes follow. It exists
// for others only when the bytes came whole, so one that broke off is simply sent again.

import { HUB_ACTS, HUB_FILE_MAX_BYTES } from "@hq/contracts";
import { useSyncExternalStore } from "react";
import { ask } from "../api/client.js";
import { hashAndPages } from "../upload/hashing.js";
import { type ActBody, codeOf, type HubCode, putFile } from "./api.js";
import { place } from "./place.js";

export type Sending = {
  key: string;
  file: File;
  state: "ready" | "sending" | "sent" | "failed";
  /** From 0 to 1. */
  part: number;
  why?: HubCode | "empty";
  /** The end was shown and closed: nothing more is said about it. */
  told?: boolean;
};
type SendTo = ActBody<"add_file">["to"];

let list: Sending[] = [];
let count = 0;
const listeners = new Set<() => void>();
const set = (next: Sending[]) => {
  list = next;
  for (const tell of listeners) tell();
};
const patch = (key: string, over: Partial<Sending>) =>
  set(list.map((one) => (one.key === key ? { ...one, ...over } : one)));

/** Refused for good: sending the same file again would not change it. */
export const isRefused = (one: Sending) =>
  one.why === "too_large" || one.why === "type_not_taken" || one.why === "empty";
/** Chosen, and still to go. */
export const isLeft = (one: Sending) =>
  one.state === "ready" || (one.state === "failed" && !isRefused(one));

export const outbox = {
  get: () => list,
  add(files: File[]) {
    const known = (file: File) =>
      list.some(
        ({ file: one }) =>
          one.name === file.name &&
          one.size === file.size &&
          one.lastModified === file.lastModified,
      );
    const made = files
      .filter((file) => !known(file))
      .map((file): Sending => {
        const why =
          file.size === 0 ? "empty" : file.size > HUB_FILE_MAX_BYTES ? "too_large" : undefined;
        const state = why ? "failed" : "ready";
        return { key: String(++count), file, state, part: 0, ...(why ? { why } : {}) };
      });
    set([...list, ...made]);
  },
  drop: (key: string) => set(list.filter((one) => one.key !== key)),
  /** All of it, also what is going: the one on its way may still arrive, no other starts. */
  clear() {
    window.removeEventListener("beforeunload", hold);
    set([]);
  },
  /** The window opens. It starts anew after an end that was seen, or where there is nothing to tell. */
  open() {
    if (atEnd(list) && list.every((one) => one.told || one.state === "sent")) set([]);
  },
  /** The window closes: an end it showed has been told. */
  leave() {
    if (atEnd(list)) set(list.map((one) => ({ ...one, told: true })));
  },
  /** Sends what is left, one after another. `after`: at the end, when at least one has gone. */
  async send(to: SendTo, after: () => void) {
    if (list.some((one) => one.state === "sending")) return;
    window.addEventListener("beforeunload", hold);
    let gone = false;
    for (const { key, file } of list.filter(isLeft)) {
      // Taken out meanwhile.
      if (!list.some((one) => one.key === key)) continue;
      patch(key, { state: "sending", part: 0, why: undefined });
      try {
        await sendOne(file, to, (part) => patch(key, { part }));
        patch(key, { state: "sent", part: 1 });
        gone = true;
      } catch (error) {
        patch(key, { state: "failed", part: 0, why: codeOf(error) });
      }
    }
    window.removeEventListener("beforeunload", hold);
    if (gone) after();
  },
};
/** At least one has gone and nothing is left to go. One that was refused for good does not hold up the end. */
export const atEnd = (all: Sending[]) =>
  all.some((one) => one.state === "sent") &&
  all.every((one) => one.state === "sent" || (one.state === "failed" && isRefused(one)));

/** The page is left while a file goes: the browser asks first. */
const hold = (event: BeforeUnloadEvent) => event.preventDefault();

/** Reading the file for its hash is a small part of the way. */
const READING = 0.1;
async function sendOne(file: File, to: SendTo, onPart: (part: number) => void) {
  const { sha256 } = await hashAndPages({ kind: "blob", blob: file }, false, (done) =>
    onPart((done / file.size) * READING),
  );
  const { id } = await ask(HUB_ACTS.add_file.answer, `${place().api}/acts/add_file`, {
    method: "POST",
    body: HUB_ACTS.add_file.body.parse({
      name: file.name.slice(-300),
      type: file.type.slice(0, 100) || "application/octet-stream",
      bytes: file.size,
      sha256,
      to,
    }),
  });
  await putFile(id, file, (part) => onPart(READING + part * (1 - READING)));
}

export const useSending = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    },
    outbox.get,
    outbox.get,
  );
