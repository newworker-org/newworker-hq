// Where kept files live, as keys. The database keeps the key (record.storage_key for the raw
// copy, record.text_key for the reader's text), never a full path. The record service uses
// the same layout (services/record/src/record_service/storage.py):
//   brains/<brain id>/raw/<sha256>          the file exactly as it arrived
//   brains/<brain id>/up/<upload id>       a file sent in parts (its SHA-256 is not known here)
//   brains/<brain id>/text/<record id>/<text sha256>.txt  the reader's text, written by the
//       record service. Passage offsets count Unicode code points of this text, not UTF-16
//       units: slice it with Array.from(text), never with text.slice().
//   brains/<brain id>/view/<record id>/<view sha256>.<html|json>  a file's view for the screen (Dosyalar D-F3), written
//       by the record service; the record's meta.view_key names it. GET files/:id/view reads it.
//   brains/<brain id>/reports/<report id>.<our|their>.<hash>.pdf  a report's printed file (P.3), kept once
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

export function textKey(brainId: string, recordId: string, textSha256: string): string {
  if (!UUID.test(brainId) || !UUID.test(recordId) || !SHA256.test(textSha256)) {
    throw new Error("A text key needs a Brain id, a record id and the text's SHA-256.");
  }
  return `brains/${brainId}/text/${recordId}/${textSha256}.txt`;
}

/** A file sent in parts, kept under its upload's id until the record service reads it. */
export function upKey(brainId: string, uploadId: string): string {
  if (!UUID.test(brainId) || !UUID.test(uploadId)) {
    throw new Error("An upload key needs a Brain id and an upload id.");
  }
  return `brains/${brainId}/up/${uploadId}`;
}

/**
 * P.3: the printed PDF of one whole-Brain report, kept once and never changed. "our" is the whole report as we read
 * it; "their" is what a customer's Üye reads (auth/face.ts reportOne), printed only for the guest edition and the
 * first report.
 */
export function reportPdfKey(
  brainId: string,
  reportId: string,
  side: "our" | "their",
  /** The first 16 hex of the SHA-256 of what is printed: what they may see changes, so does the file. */
  printed: string,
): string {
  if (!UUID.test(brainId) || !UUID.test(reportId) || !/^[0-9a-f]{16}$/.test(printed)) {
    throw new Error("A report's PDF key needs a Brain id, a report id and the print's hash.");
  }
  return `brains/${brainId}/reports/${reportId}.${side}.${printed}.pdf`;
}

/** A key is parts of letters, digits, ".", "_" and "-", joined by "/". No part is "." or "..". */
export function isPlainKey(key: string): boolean {
  const parts = key.split("/");
  return key !== "" && parts.every((p) => PART.test(p) && p !== "." && p !== "..");
}
