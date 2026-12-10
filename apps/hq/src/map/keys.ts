// The words of the Map's keys for Güven and Kaynak (W4.4): the app's own trust and record-kind words.
// Apart from look.ts, which the share page loads.

import { KIND_WORDS } from "../ask/format.js";
import { TRUST_WORD } from "../ui/wordlist.js";
import { SOURCE_KINDS } from "./look.js";

/** A selected topic's dots under Güven, in look.ts FACT_TRUST's order. */
export const FACT_TRUST_STEPS = [TRUST_WORD.confirmed, TRUST_WORD.checked, TRUST_WORD.draft];
/** Kaynak's colours, in look.ts SOURCE_TOKENS's order: five kinds, then Diğer. */
export const SOURCE_STEPS = [...SOURCE_KINDS.map((k) => KIND_WORDS[k]), "Diğer"];
export const NO_SOURCE = "Kaynak yok";
export const PICK_TOPIC = "Bir konu seçin";
