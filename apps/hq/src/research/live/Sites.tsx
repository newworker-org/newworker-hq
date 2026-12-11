// "Okunan siteler" (design 1, part 10.3): in place of Gruplar while a round runs. 264 wide; a head of 32 with the
// count; rows of 32: the site's mark (the live square while it is read), the host, its fact count. A blocked site
// says "engellendi", a site with nothing "yok". The one read now on top, then newest read. At most 12 rows, then
// "N site daha" opens the rest in place. A press lights that site's facts on the Map; a second press ends it.

import { useState } from "react";
import { Row } from "../../ui/parts/Row.js";
import { Alive } from "../../upload/Alive.js";
import { Rolling } from "./Rolling.js";
import type { LiveReply } from "./samples.js";
import { SiteMark } from "./TopLine.js";
import { words } from "./words.js";

export const SITES_SHOWN = 12;

type Site = LiveReply["sites"][number];

function Mark({ site }: { site: Site }) {
  if (site.state === "reading") return <Alive className="live-blink" />;
  if (site.state === "blocked")
    return <span aria-hidden="true" className="block size-[9px] flex-none border border-grey-5" />;
  return <SiteMark host={site.host} />;
}

export function Sites({
  sites,
  lit,
  onLight,
}: {
  sites: LiveReply["sites"];
  lit: string | null;
  onLight: (host: string | null) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? sites : sites.slice(0, SITES_SHOWN);
  const more = sites.length - shown.length;
  return (
    <section
      aria-label={words.sitesHead}
      data-live-sites=""
      className="pointer-events-auto flex max-h-full min-h-0 w-[264px] flex-col border border-grey-3 bg-grey-1"
    >
      <h2 className="flex h-8 flex-none items-center justify-between border-b border-grey-2 px-3 text-name font-medium text-paper">
        {words.sitesHead}
        <span className="num text-grey-5">{sites.length.toLocaleString("tr-TR")}</span>
      </h2>
      <div className="min-h-0 overflow-auto">
        {shown.map((site) => (
          // The pops (R2.3) are born at the right of their site's row: the layer finds it by this mark.
          <div key={site.host} data-live-site={site.host}>
            <Row
              pressed={lit === site.host}
              onPress={() => onLight(lit === site.host ? null : site.host)}
              cells={[
                <span key="h" className="flex min-w-0 items-center gap-2">
                  <span className="grid w-4 flex-none place-items-center">
                    <Mark site={site} />
                  </span>
                  <span className="truncate text-name text-paper">{site.host}</span>
                </span>,
                site.state === "blocked" ? (
                  words.blocked
                ) : site.state === "none" ? (
                  words.none
                ) : (
                  <Rolling key="n" value={site.facts} />
                ),
              ]}
            />
          </div>
        ))}
        {more > 0 && (
          <div data-live-more="">
            <Row
              onPress={() => setAll(true)}
              cells={[
                <span key="m" className="text-grey-6">
                  {words.more(more)}
                </span>,
                "",
              ]}
            />
          </div>
        )}
        {all && sites.length > SITES_SHOWN && (
          <Row
            onPress={() => setAll(false)}
            cells={[
              <span key="m" className="text-grey-6">
                {words.showFirst(SITES_SHOWN)}
              </span>,
              "",
            ]}
          />
        )}
      </div>
    </section>
  );
}
