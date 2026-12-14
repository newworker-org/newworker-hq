// A place whose page comes in a later set. A Brain's Geçmiş is places/History.tsx. Ekipler has its page (Teams.tsx),
// Ayarlar its own (Settings.tsx), Kurallar its own (Rules.tsx). Until frame/built.ts turns one
// on, its address is the not-found page; once on, a quiet page says so.
// Bugün has its page (today/Queue.tsx, F10): a Brain's own Bugün is the same page for that Brain (sitting 2, C3).

import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { brainsQuery } from "../api/queries.js";
import { BUILT } from "../frame/built.js";
import { BRAIN_PLACES, type BrainPlaceKey, PLACE_NAME } from "../frame/scope.js";
import { Queue } from "../today/Queue.js";
import { H1, useTitle } from "../ui/bits.js";
import { NotFound } from "./Brain.js";
import { History } from "./History.js";
import { HouseRules, Rules as RulesOf } from "./Rules.js";
import { Settings } from "./Settings.js";
import { OurTeams, Teams as TeamsOf } from "./Teams.js";

export function Soon({ name }: { name: string }) {
  useTitle(name);
  return (
    <div className="grid h-full place-items-center p-gutter">
      <div className="text-center">
        <H1 className="text-head font-medium">{name}</H1>
        <p className="mt-2 text-name text-grey-5">{`${name} sonraki sette.`}</p>
      </div>
    </div>
  );
}

// A place that is not built has no address either: it is the not-found page, until BUILT turns it on.
// "/teams", the HQ's old address of the teams, is our own Brain's Ekipler.
export const Teams = () => (BUILT.teams ? <OurTeams /> : <NotFound />);
export const Rules = () => (BUILT.rules ? <HouseRules /> : <NotFound />);

/** A tab of one Brain that has no page yet: /brains/<slug>/<today | teams | live | rules | settings>. */
export function BrainSoon() {
  const { slug, tab } = useParams({ from: "/brains/$slug/$tab" });
  if (!(BRAIN_PLACES as readonly string[]).includes(tab)) return <NotFound />;
  if (tab === "today") return <BrainToday key={slug} slug={slug} />;
  if (tab === "teams" && BUILT.teams) return <TeamsOf slug={slug} />;
  if (tab === "settings" && BUILT.settings) return <Settings key={slug} slug={slug} />;
  if (tab === "live" && BUILT.brainHistory) return <History key={slug} slug={slug} />;
  if (tab === "rules" && BUILT.rules) return <RulesOf key={slug} slug={slug} />;
  const built = {
    teams: BUILT.teams,
    rules: BUILT.rules,
    live: BUILT.brainHistory,
    settings: BUILT.settings,
  };
  if (!built[tab as Exclude<BrainPlaceKey, "today">]) return <NotFound />;
  return <Soon name={PLACE_NAME[tab as BrainPlaceKey]} />;
}

/** A Brain's own Bugün: the queue of this Brain only, with its Paylaşım, lines and suggestions beside it. */
function BrainToday({ slug }: { slug: string }) {
  const card = useQuery(brainsQuery).data?.brains.find((b) => b.slug === slug);
  // Until the list arrives the Brain is named by its address only: the queue reads by the address anyway.
  return <Queue brain={{ slug, name: card?.name ?? slug, ...(card ? { card } : {}) }} />;
}
