// Who did something, as a screen says it: a person of the company by name, one of us by our card, an agent by the name in
// its team's file, and a rule as "Kural".

import type { WorkEvent } from "@hq/contracts";
import { WORDS } from "../../customer/work/words.js";
import type { CustomerTx } from "../customer/tx.js";

export type Who = { name: string; kind: WorkEvent["whoKind"] };
export type NameOf = (who: string | null) => Who;

export async function namesOf(
  tx: CustomerTx & {
    teams: readonly {
      file: { team: { agents: readonly { key: string; name: string }[] } };
    }[];
  },
): Promise<NameOf> {
  const rows = await tx.query<{ who: string; name: string | null }>(
    `select 'theirs:' || id as who, name from customer_person
     union all select 'ours:' || person_id, name from our_card`,
  );
  const people = new Map(rows.map((r) => [r.who, r.name]));
  const agents = new Map<string, string>(
    tx.teams.flatMap((t) => t.file.team.agents.map((a) => [`agent:${a.key}`, a.name] as const)),
  );
  return (who) => {
    const [kind = "", key = ""] = (who ?? "").split(":", 2);
    if (kind === "theirs") return { name: people.get(who ?? "") ?? WORDS.gone, kind: "person" };
    if (kind === "ours") return { name: people.get(who ?? "") ?? WORDS.us, kind: "newworker" };
    if (kind === "agent") return { name: agents.get(who ?? "") ?? key, kind: "agent" };
    return { name: WORDS.rule, kind: "rule" };
  };
}
