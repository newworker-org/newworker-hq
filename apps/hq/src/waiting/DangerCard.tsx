// Plan 6, task S4.1b (0072): the danger acts' cards. A request on a customer's Brain that waits for a second founder
// is a card on Bugün and in Bekleyen; it is decided only in Ayarlar' Tehlike bölgesi (the Brain's name is typed there),
// so the card says who asked for what and opens that place. The asker's own card is quiet: it waits for another
// founder. A Brain whose deletion day came has a card that is only seen (Gördüm), drawn by ItemBody: DayLine above, DayLink on the row of Gördüm.

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { meQuery } from "../api/queries.js";
import { ACT_WORD, DANGER_HASH } from "../places/settings/Danger.js";
import { button } from "../ui/bits.js";
import type { QueueLine } from "./types.js";

/** The one press on a day card: it only says the card was seen. */
export const DAY_WORD: Record<string, string> = { dismiss: "Gördüm" };

/** True when the line is a danger request the signed-in person asked for: not theirs to confirm. */
export function useAskedByMe(line: QueueLine): boolean {
  const me = useQuery(meQuery).data?.person.id;
  return line.danger !== undefined && me !== undefined && line.danger.asked_by.id === me;
}

/** The link that opens the Brain's Tehlike bölgesi with its Yok et level open. */
function ZoneLink({ slug, main }: { slug: string; main: boolean }) {
  return (
    <Link
      to="/brains/$slug/$tab"
      params={{ slug, tab: "settings" }}
      hash={DANGER_HASH}
      className={button(main)}
    >
      Tehlike bölgesini aç
    </Link>
  );
}

/** A request's card: who asked for which act, and the way to Onayla or Reddet (or Vazgeç for the asker). */
export function DangerBody({ line }: { line: QueueLine }) {
  const mine = useAskedByMe(line);
  const slug = line.brain?.slug ?? null;
  const danger = line.danger;
  if (!danger) return null;
  const word = ACT_WORD[danger.action];
  return (
    <div className="grid justify-items-start gap-2">
      <p className="text-grey-7">
        {mine
          ? `${word} isteğiniz ikinci bir kurucunun onayını bekliyor.`
          : `${danger.asked_by.name}, ${word} istedi. Onayınızı bekliyor.`}
      </p>
      <p className="text-grey-5">Onaylanınca önce yedek alınır, sonra çalışır.</p>
      {slug !== null && <ZoneLink slug={slug} main={!mine} />}
    </div>
  );
}

/** What a day card says: the wait ended, and the erase may run now. */
export function DayLine({ line }: { line: QueueLine }) {
  return (
    <p className="text-grey-7">
      {line.brain?.name ?? "Beyin"} için bekleme bitti. Silme adımı artık çalıştırılabilir.
    </p>
  );
}

/** The day card's way to the Brain's Tehlike bölgesi, on the row of its Gördüm. */
export function DayLink({ line }: { line: QueueLine }) {
  const slug = line.brain?.slug ?? null;
  return slug === null ? null : <ZoneLink slug={slug} main={false} />;
}
