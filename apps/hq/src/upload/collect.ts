// What a drop or a pick holds: files, each with the folder path it sat in. Hidden files and
// folders (a name that starts with ".") are left out and counted, as "pnpm file:keep" leaves them.

// A drop has no limit on its files. Only a file over MAX_FILE_BYTES is refused here (queue.ts).

export type Picked = { file: File; path: string };
export type Collected = { picked: Picked[]; hidden: number };

const hidden = (name: string) => name.startsWith(".");

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((done, fail) => entry.file(done, fail));
}

async function entriesOf(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  // A reader gives its entries in pieces. An empty piece is the end.
  for (;;) {
    const piece = await new Promise<FileSystemEntry[]>((done, fail) =>
      reader.readEntries(done, fail),
    );
    if (piece.length === 0) return all;
    all.push(...piece);
  }
}

async function walk(entry: FileSystemEntry, path: string, into: Collected): Promise<void> {
  if (hidden(entry.name)) {
    into.hidden += 1;
    return;
  }
  if (entry.isFile) {
    into.picked.push({ file: await fileOf(entry as FileSystemFileEntry), path });
    return;
  }
  if (entry.isDirectory) {
    const inside = path === "" ? entry.name : `${path}/${entry.name}`;
    for (const child of await entriesOf(entry as FileSystemDirectoryEntry)) {
      await walk(child, inside, into);
    }
  }
}

/** Files and folders dropped on the page. Call it inside the drop event: the entries are lost after it. */
export async function fromDrop(data: DataTransfer): Promise<Collected> {
  const out: Collected = { picked: [], hidden: 0 };
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  if (entries.length === 0) return fromList(data.files);
  for (const entry of entries) await walk(entry, "", out);
  return out;
}

/** Files from a file picker. A folder picker gives each file its path in webkitRelativePath. */
export function fromList(list: FileList | null | undefined): Collected {
  const out: Collected = { picked: [], hidden: 0 };
  for (const file of Array.from(list ?? [])) {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
    const parts = relative === "" ? [] : relative.split("/").slice(0, -1);
    if (hidden(file.name) || parts.some(hidden)) out.hidden += 1;
    else out.picked.push({ file, path: parts.join("/") });
  }
  return out;
}
