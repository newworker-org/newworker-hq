// The papers of a customer: what was signed or handed over, the guides everybody gets, and the files that were sent here
// and belong to no meeting, request or stage.

import type { HubDocument, HubDocuments, HubGuide } from "@hq/contracts";
import { names } from "./people.js";
import { FILE, type FileRow, fileOut } from "./rows.js";
import { type HubTx, PRODUCT, rowsOf } from "./tx.js";

export async function documents(tx: HubTx): Promise<HubDocuments> {
  // A file that is not shown yet and a removed paper are left out here too, for our side reads the same words.
  const papers = await rowsOf<Omit<HubDocument, "file"> & { file: FileRow | null }>(
    tx,
    `select d.id, d.no, d.shelf, d.title, d.state, d.day as date, d.ends_on, d.lines, ${PRODUCT},
            ${FILE} as file, s.no as stage
       from hub_document d
       left join customer_product p on p.id = d.product_id
       left join hub_file f on f.id = d.file_id and f.shown
       left join hub_stage s on s.id = d.stage_id
      where d.removed_at is null
      order by d.state <> 'to_sign', d.state = 'replaced', d.day desc, d.no desc`,
  );
  const guides = await rowsOf<HubGuide>(
    tx,
    "select id, no, shelf, product, title, lines, text from hub_guide_now order by no",
  );
  const files = await rowsOf<FileRow>(
    tx,
    `select f.id, f.no, f.name, f.type, f.bytes, f.at, f.who as by from hub_file f
      where f.shown and num_nonnulls(f.stage_id, f.meeting_id, f.request_id) = 0
        and not exists (select from hub_document d where d.file_id = f.id)
        and not exists (select from hub_delivery x where x.file_id = f.id)
        and not exists (select from hub_request_line l where l.file_id = f.id)
      order by f.at desc, f.no desc`,
  );
  const who = await names(tx);
  return {
    documents: papers.map(({ file, ...d }) => ({ ...d, file: file && fileOut(file, who) })),
    guides,
    files: files.map((f) => fileOut(f, who)),
  };
}
