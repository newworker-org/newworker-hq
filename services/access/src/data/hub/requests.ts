// The requests of a customer, and one of them whole: what was asked, by whom, who of us answers it, and what was said since. Everybody of the customer
// reads every request of that customer (0110), and anybody of them may write under it.

import type { HubRequest, HubRequestShort, HubRequests } from "@hq/contracts";
import { names } from "./people.js";
import { FILE, type FileRow, fileOut } from "./rows.js";
import { type HubTx, PRODUCT, rowsOf } from "./tx.js";

type Asked = { from_person: string; owner: string | null };
type RequestRow = Omit<HubRequest, "from" | "owner" | "files" | "lines" | "can"> & Asked;
type LineRow = Omit<HubRequest["lines"][number], "by" | "file"> & {
  who: string;
  file: FileRow | null;
};

const SHORT = `r.id, r.no, r.kind, r.title, r.state, r.from_person, r.owner, r.at, r.answer_due, r.first_answer_at,
            coalesce((select max(l.at) from hub_request_line l where l.request_id = r.id), r.at) as last_at`;

/** Every request: the one that waits for them first, then the ones in work, then the done ones, the newest word first. */
export async function requests(tx: HubTx): Promise<HubRequests> {
  const rows = await rowsOf<Omit<HubRequestShort, "from" | "owner"> & Asked>(
    tx,
    `select x.* from (select ${SHORT} from hub_request r) x
      order by x.state = 'done', x.state <> 'waits_for_you', x.last_at desc, x.no desc`,
  );
  const [promise] = await rowsOf<Omit<HubRequests, "requests">>(
    tx,
    `select json_build_object('ask', ask_minutes, 'problem', problem_minutes, 'complaint', complaint_minutes) as answer_minutes,
            json_build_object('from', day_from, 'until', day_until) as working_hours
       from hub_settings`,
  );
  if (!promise) throw new Error("the hub of this customer has no settings");
  const who = await names(tx);
  return {
    ...promise,
    requests: rows.map(({ from_person, owner, ...rest }) => {
      const from = who.of(from_person);
      if (!from) throw new Error("a request without a sender");
      return { ...rest, from, owner: who.of(null, owner) };
    }),
  };
}

/** By its number. Null: this customer has no such request. */
export async function request(tx: HubTx, no: number): Promise<HubRequest | null> {
  const [r] = await rowsOf<RequestRow>(
    tx,
    `select ${SHORT}, r.text, ${PRODUCT}, r.page,
            (select m.no from hub_meeting m where m.request_id = r.id order by m.no desc limit 1) as meeting
       from hub_request r left join customer_product p on p.id = r.product_id
      where r.no = $1`,
    [no],
  );
  if (!r) return null;
  const files = await rowsOf<FileRow>(
    tx,
    // A file that hangs on a line stands there, not a second time.
    `select f.id, f.no, f.name, f.type, f.bytes, f.at, f.who as by from hub_file f
      where f.request_id = $1 and f.shown
        and not exists (select from hub_request_line l where l.request_id = $1 and l.file_id = f.id)
      order by f.no`,
    [r.id],
  );
  const lines = await rowsOf<LineRow>(
    tx,
    `select l.id, l.who, l.at, l.text, ${FILE} as file
       from hub_request_line l left join hub_file f on f.id = l.file_id and f.shown
      where l.request_id = $1 order by l.at, l.id`,
    [r.id],
  );
  const who = await names(tx);
  const { from_person, owner, ...rest } = r;
  const from = who.of(from_person);
  if (!from) throw new Error("a request without a sender");
  return {
    ...rest,
    from,
    owner: who.of(null, owner),
    files: files.map((f) => fileOut(f, who)),
    lines: lines.map(({ who: wrote, file, ...line }) => {
      const by = who.by(wrote);
      if (!by) throw new Error("a line of a request that no person wrote");
      return { ...line, by, file: file && fileOut(file, who) };
    }),
    can: { write: true },
  };
}
