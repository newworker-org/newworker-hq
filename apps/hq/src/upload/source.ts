// What a queued file's bytes are: a blob (a file, or a stored member of a ZIP), or later a member of a
// ZIP that was deflated. Plain data, so it can be sent to the hashing worker.

export type Source = { kind: "blob"; blob: Blob };

export const sizeOf = (source: Source): number => source.blob.size;

/** The bytes from `from` up to `to`. Never the whole file unless it is asked for. */
export async function sliceOf(source: Source, from: number, to: number): Promise<Blob> {
  return source.blob.slice(from, to);
}
