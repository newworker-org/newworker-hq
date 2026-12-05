// Bugün, Ekipler and Kurallar: places in the top bar whose pages come in a later set. A quiet page says
// so. Bugün (today's work and what waits for a person) has no page anywhere yet, so it says what it will
// hold; the mark and Harita open the Map until it is built.

import { useParams } from "@tanstack/react-router";
import { BRAIN_PLACES, type BrainPlaceKey, PLACE_NAME } from "../frame/scope.js";
import { H1, useTitle } from "../ui/bits.js";
import { NotFound } from "./Brain.js";

/** What a place will hold, said in one line, where there is more to say than "later". */
const WILL: Record<string, string> = {
  Bugün: "Bugün yapılan işler ve sizi bekleyenler burada olacak.",
};

export function Soon({ name }: { name: string }) {
  useTitle(name);
  return (
    <div className="grid h-full place-items-center p-gutter">
      <div className="text-center">
        <H1 className="text-[17px] font-medium">{name}</H1>
        <p className="mt-2 text-[14px] text-grey-5">{WILL[name] ?? `${name} sonraki sette.`}</p>
      </div>
    </div>
  );
}

export const Today = () => <Soon name="Bugün" />;
export const Teams = () => <Soon name="Ekipler" />;
export const Rules = () => <Soon name="Kurallar" />;

/** A tab of one Brain that has no page yet: /brains/<slug>/<today | teams | live | rules>. */
export function BrainSoon() {
  const { tab } = useParams({ from: "/brains/$slug/$tab" });
  if (!(BRAIN_PLACES as readonly string[]).includes(tab)) return <NotFound />;
  return <Soon name={PLACE_NAME[tab as BrainPlaceKey]} />;
}
