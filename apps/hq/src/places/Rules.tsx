// Kurallar (plan 4, task K.2): the rules a Brain works under, read only, in five blocks: Saklama, Kim görür,
// Her zaman bir kişi onaylar, Bakım, Sınırlar. The access service builds them from config (GET rules, GET
// brains/:slug/rules). In Onlar, and for a customer's person, the read has no Sınırlar and no money. A line this
// Brain changed comes first in its block, with "bu Beyne özel". A rule that is ruled but not yet built says so.

import type { RuleBlock, RulesReply } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type Asked, brainQuery, meQuery, rulesQuery, useAsked } from "../api/queries.js";
import { dayOf } from "../ask/format.js";
import { frameKind } from "../frame/kind.js";
import { useView } from "../frame/View.js";
import { H1, useTitle } from "../ui/bits.js";
import { RowsLoading } from "../ui/parts/Row.js";
import { Failed, Unready } from "../ui/states.js";
import { NotFound } from "./Brain.js";

export const BLOCK_TITLE: Record<RuleBlock, string> = {
  saklama: "Saklama",
  kim: "Kim görür",
  onay: "Her zaman bir kişi onaylar",
  bakim: "Bakım",
  sinirlar: "Sınırlar",
};

type Line = RulesReply["blocks"][number]["lines"][number];

/** gün.ay.yıl, the day in Istanbul. */
const day = (iso: string) => {
  const [y, m, d] = dayOf(iso).split("-");
  return `${d}.${m}.${y}`;
};

/** What stands at the right of a line: this Brain's own mark, and "henüz uygulanmıyor" while the rule is not built. */
export const lineNote = (line: Line): string =>
  [
    line.own === null ? null : `bu Beyne özel · ${line.own.by} · ${day(line.own.at)}`,
    line.live ? null : "henüz uygulanmıyor",
  ]
    .filter((x) => x !== null)
    .join(" · ");

/** The line under the heading: how many rules this Brain set for itself, or nothing. */
export const ownCount = (rules: RulesReply): string | null => {
  const n = rules.blocks.reduce((sum, b) => sum + b.lines.filter((l) => l.own !== null).length, 0);
  return n === 0 ? null : `${n} kural bu Beyne özel.`;
};

/** The Brain's own lines first, each set in the order the house gives. */
export const inOrder = (lines: readonly Line[]): Line[] => [
  ...lines.filter((l) => l.own !== null),
  ...lines.filter((l) => l.own === null),
];

function RuleLine({ line }: { line: Line }) {
  return (
    <li className="flex min-h-8 items-center gap-6 border-b border-grey-2 px-3 py-1">
      <span className="text-grey-6">{line.text}</span>
      <span className="ml-auto flex-none text-grey-5">{lineNote(line)}</span>
    </li>
  );
}

function Blocks({ asked }: { asked: Asked<RulesReply> }) {
  if (asked.data === undefined) {
    if (asked.code === null) return <RowsLoading n={12} />;
    if (asked.code === "not_signed_in") return null;
    return <Failed what="Kurallar yüklenemedi." onRetry={asked.again} retrying={asked.asking} />;
  }
  return (
    <>
      {asked.data.blocks.map((block) => (
        <section key={block.key} aria-label={BLOCK_TITLE[block.key]} className="grid gap-3">
          <h2 className="text-head font-medium">{BLOCK_TITLE[block.key]}</h2>
          <ul className="border-t border-grey-2">
            {inOrder(block.lines).map((line) => (
              <RuleLine key={line.key} line={line} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Page({ slug, title }: { slug: string | null; title: string }) {
  useTitle(title);
  const role = useQuery(meQuery).data?.person.role;
  const [view] = useView(slug);
  const theirs = view === "their" || role === "customer";
  const asked = useAsked(rulesQuery(slug, theirs ? "theirs" : "ours"));
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid w-full max-w-[720px] grid-cols-1 content-start gap-10 px-gutter py-6">
        <div className="grid gap-2">
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">Kurallar</H1>
          {asked.data && ownCount(asked.data) && (
            <p className="leading-normal text-grey-6">{ownCount(asked.data)}</p>
          )}
        </div>
        <Blocks asked={asked} />
      </div>
    </div>
  );
}

/** /rules: the house's rules. */
export function HouseRules() {
  return <Page slug={null} title="Kurallar" />;
}

/** /brains/<slug>/rules */
export function Rules({ slug }: { slug: string }) {
  const asked = useAsked(brainQuery(slug));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return (
      <div className="p-gutter">
        <Unready asked={asked} />
      </div>
    );
  }
  const brain = asked.data.brain;
  return (
    <Page
      key={slug}
      slug={slug}
      title={`Kurallar · ${frameKind(brain) === "own" ? "newworker" : brain.name}`}
    />
  );
}
