// Ekipler and Kurallar: places in the top bar whose pages come in a later set. A quiet page says so.

import { useParams } from "@tanstack/react-router";
import { BRAIN_PLACES, type BrainPlaceKey, PLACE_NAME } from "../frame/scope.js";
import { H1, useTitle } from "../ui/bits.js";
import { NotFound } from "./Brain.js";

export function Soon({ name }: { name: string }) {
  useTitle(name);
  return (
    <div className="grid h-full place-items-center p-gutter">
      <div className="text-center">
        <H1 className="text-[17px] font-medium">{name}</H1>
        <p className="mt-2 text-[14px] text-grey-5">{name} sonraki sette.</p>
      </div>
    </div>
  );
}

export const Teams = () => <Soon name="Ekipler" />;
export const Rules = () => <Soon name="Kurallar" />;

/** A tab of one Brain that has no page yet: /brains/<slug>/<today | teams | live | rules>. */
export function BrainSoon() {
  const { tab } = useParams({ from: "/brains/$slug/$tab" });
  if (!(BRAIN_PLACES as readonly string[]).includes(tab)) return <NotFound />;
  return <Soon name={PLACE_NAME[tab as BrainPlaceKey]} />;
}
