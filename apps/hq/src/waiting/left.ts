// A decision that was held when the page went away was sent with keepalive, and nobody saw whether it
// landed. Its draft says `left`. When the page comes back, the line (or the group) is read again before
// the form says "Bu karar kaydedilmedi": if it is closed, the decision did land and the draft goes; if it
// is still open, the draft is shown as unsent.

import { useEffect, useState } from "react";
import { api } from "../api/client.js";
import { clearDraft, readDraft, writeDraft } from "./draft.js";
import { settle } from "./hold.js";
import type { QueueLine } from "./types.js";

const PAGES = 20;

/** Is this line still in the open queue? A read that fails, or too long a list, says yes (the safe side). */
export async function lineIsOpen(line: QueueLine): Promise<boolean> {
  try {
    let before: string | undefined;
    let beforeId: string | undefined;
    for (let page = 0; page < PAGES; page++) {
      const reply = await api.queue({
        ...(line.brain ? { brain: line.brain.slug } : {}),
        // A `file` or `upload` line (line E4) is read with no kind.
        ...(line.kind === "file" || line.kind === "upload" ? {} : { kind: line.kind }),
        limit: 50,
        ...(before !== undefined && beforeId !== undefined ? { before, before_id: beforeId } : {}),
      });
      if (reply.items.some((l) => l.id === line.id)) return true;
      if (reply.next === null || reply.next_id === null) return false;
      before = reply.next;
      beforeId = reply.next_id;
    }
    return true;
  } catch {
    return true;
  }
}

/** Turn a `left` draft into an `unsent` one (still open) or drop it (closed). */
async function resolveLeft(key: string, stillOpen: () => Promise<boolean>): Promise<boolean> {
  const d = readDraft(key);
  if (d?.left !== true) return true;
  if (await stillOpen()) {
    const rest: Partial<Omit<typeof d, "at">> = { ...d };
    delete rest.left;
    writeDraft(key, { ...rest, unsent: true });
    return true;
  }
  clearDraft(key);
  return false;
}

/**
 * False until a draft marked `left` has been checked. Nothing to check: true at once. A line found closed
 * leaves the list as a decided one does (`settle`).
 */
export function useLeftChecked(key: string, line: QueueLine): boolean {
  const [ready, setReady] = useState(() => readDraft(key)?.left !== true);
  useEffect(() => {
    if (ready) return;
    let alive = true;
    void resolveLeft(key, () => lineIsOpen(line)).then((open) => {
      if (!alive) return;
      if (!open) settle(key);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [ready, key, line]);
  return ready;
}

/** The same for a group: closed means decided. Returns whether the draft is to be shown as unsent. */
export function useGroupLeft(
  key: string,
  slug: string,
  groupId: string,
  start: { left?: true; unsent?: true } | null,
): boolean {
  const [unsent, setUnsent] = useState(start?.unsent === true);
  useEffect(() => {
    if (start?.left !== true) return;
    let alive = true;
    void resolveLeft(key, async () => {
      try {
        return (await api.clashGroup(slug, groupId)).group.state !== "decided";
      } catch {
        return true;
      }
    }).then((open) => {
      if (alive) setUnsent(open && readDraft(key)?.unsent === true);
    });
    return () => {
      alive = false;
    };
  }, [start, key, slug, groupId]);
  return unsent;
}
