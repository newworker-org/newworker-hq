// Where Dosyalar reads its tree from. One line decides: the invented sample (fixtures.ts) until the server's
// `GET files/tree` (S1) is merged, then the api layer's `api.filesTree`.

import type { FilesTreeReply } from "@hq/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { SAMPLE_TREE } from "./fixtures.js";

const FROM_SERVER = false; // <- the one line: true once S1 is merged

export type TreeAsk = { path?: string };

const read = async (slug: string, ask: TreeAsk): Promise<FilesTreeReply> =>
  FROM_SERVER ? api.filesTree(slug, ask) : SAMPLE_TREE;

/** One folder of a Brain's tree. The start page reads the whole Brain: path ''. */
export const treeQuery = (slug: string, path = "") =>
  queryOptions({
    queryKey: ["files", "tree", slug, path],
    queryFn: () => read(slug, { path }),
  });
