// Step (c), the replaced-fact pass (switch replace_on_write, off). Shapes shared by the pure
// parts (replace/*), the data module (data/replace.ts) and the CLI. Ids, dates and text only.

/** The paper a fact comes from. Dates are ISO days. */
export type PaperRow = {
  recordId: string;
  title: string;
  docKind: string | null;
  docDate: string | null;
  docDateBasis: "stated" | "file" | "none" | null;
  /** The whole `record.meta`; its `owner` is judged with links/owner.ts `judgeOwner`. */
  meta: unknown;
  seenLevel: number | null;
  seenAreas: string[];
};

/** A fact as the step sees it. Only facts of kind 'fact' with a quote. */
export type FactRow = {
  id: string;
  /** The about thing after following `merged_into` to its end. Null: never a candidate. */
  aboutId: string | null;
  section: string;
  /** `claim.short`. */
  statement: string;
  quote: string;
  passageId: string | null;
  /** Position of the passage in its record, from 0, by start_char (then id). Null when unknown. */
  passageOrder: number | null;
  trueFrom: string | null;
  dateBasis: string | null;
  trueTo: string | null;
  replaces: string | null;
  /** Some live fact with trust checked or confirmed already has `replaces` = this id. */
  replacedBy: boolean;
  keyKind: string | null;
  keyValue: string | null;
  state: string;
  trust: string;
  paper: PaperRow;
};

/** One passage of the new fact's paper, for the quote finder. */
export type PassageText = { id: string; order: number; body: string };

export type Status = "in_force" | "old_value" | "plan" | "offer" | "draft" | "series" | "other";
export type Scope = "yes" | "no" | "unknown";

/** The model's fixed reply, parsed. `replaces` is a candidate number from 1, or null for none. */
export type Reply = { replaces: number | null; status: Status; scope: Scope; quote: string };

/** One code per refusal. Counted by the CLI; never a quote in it. */
export type RefusalCode =
  | "not_held" // the new fact is not live with trust checked or confirmed
  | "already_marked" // the new fact already has replaces or true_to (step (a) or an earlier run)
  | "old_value_words" // the new fact's quote tells an old value (trap 7): never the new side
  | "bad_kind" // the new paper's doc_kind is invoice, meeting_note or mail (P9's list)
  | "offer_paper" // the new paper's doc_kind is offer (trap 3)
  | "draft_words" // taslak / draft / öneri in the new paper's title or the quote's passage (trap 2)
  | "no_date" // no order date on the new fact (trap 8)
  | "no_candidate" // nothing passed the code filters
  | "bad_reply" // the reply did not parse
  | "none_named" // the model said replaces: none
  | "status_not_in_force"
  | "scope_not_yes"
  | "quote_not_found" // not found word for word in the new paper's passages
  | "quote_in_old" // the found quote lies inside the old fact's quote (trap 9)
  | "series" // both facts state a different month or period in their own text (trap 5)
  | "not_later" // the old fact is not strictly earlier (date, and passage for one file)
  | "period" // true_to would fall before the old fact's true_from
  | "over_cap"; // the run's call or dollar cap stopped it (PR C)

/** What one mark writes. The offsets are in the passage body (from work/quote.ts `findAll`). */
export type Mark = {
  newId: string;
  oldId: string;
  closeOn: string;
  passageId: string;
  start: number;
  end: number;
  status: Status;
  scope: Scope;
};

export type Decision = { mark: Mark } | { refused: RefusalCode };
