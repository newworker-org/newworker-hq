// Where kept files live, as keys. The database keeps the key (record.storage_key for the raw
// copy, record.text_key for the reader's text), never a full path. The record service uses
// the same layout (services/record/src/record_service/storage.py):
//   brains/<brain id>/raw/<sha256>          the file exactly as it arrived
//   brains/<brain id>/text/<record id>.txt  the reader's text, written by the record service
// Nothing here may import a Node module: a Worker will use it with R2.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const PART = /^[A-Za-z0-9._-]+$/;

export function rawKey(brainId: string, sha256: string): string {
  if (!UUID.test(brainId) || !SHA256.test(sha256)) {
    throw new Error("A raw key needs a Brain id and a SHA-256 in small hex letters.");
  }
  return `brains/${brainId}/raw/${sha256}`;
}

export function textKey(brainId: string, recordId: string): string {
  if (!UUID.test(brainId) || !UUID.test(recordId)) {
    throw new Error("A text key needs a Brain id and a record id.");
  }
  return `brains/${brainId}/text/${recordId}.txt`;
}

/** A key is parts of letters, digits, ".", "_" and "-", joined by "/". No part is "." or "..". */
export function isPlainKey(key: string): boolean {
  const parts = key.split("/");
  return key !== "" && parts.every((p) => PART.test(p) && p !== "." && p !== "..");
}
