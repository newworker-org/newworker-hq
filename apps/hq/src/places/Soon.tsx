// Ekipler and Kurallar: places in the top bar whose pages come in a later set. A quiet page says so.
// Bugün has its page (waiting/Bekleyen.tsx): in a customer's Brain it is the Onlar tab Bugün.

import { useParams } from "@tanstack/react-router";
import { BRAIN_PLACES, type BrainPlaceKey, PLACE_NAME } from "../frame/scope.js";
import { H1, useTitle } from "../ui/bits.js";
import { Bekleyen } from "../waiting/Bekleyen.js";
import { NotFound } from "./Brain.js";

export function Soon({ name }: { name: string }) {
  useTitle(name);
  return (
    <div className="grid h-full place-items-center p-gutter">
      <div className="text-center">
        <H1 className="text-[17px] font-medium">{name}</H1>
        <p className="mt-2 text-[14px] text-grey-5">{`${name} sonraki sette.`}</p>
      </div>
    </div>
  );
}

export const Teams = () => <Soon name="Ekipler" />;
export const Rules = () => <Soon name="Kurallar" />;

/** A tab of one Brain that has no page yet: /brains/<slug>/<today | teams | live | rules>. */
export function BrainSoon() {
  const { slug, tab } = useParams({ from: "/brains/$slug/$tab" });
  if (!(BRAIN_PLACES as readonly string[]).includes(tab)) return <NotFound />;
  if (tab === "today") return <Bekleyen key={slug} brain={slug} />;
  return <Soon name={PLACE_NAME[tab as BrainPlaceKey]} />;
}
