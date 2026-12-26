// The sources behind a sentence: small numbers after it. A press opens the finding itself: the words on the page, the
// address, the day, what the checker said. The claims of a case are read once and shared by its page.

import type { WorkClaim } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { claimsQuery } from "../api.js";
import { Box } from "../kit/Box.js";
import { type Tone, Word } from "../kit/Say.js";
import { date } from "../say.js";
import { W } from "../words.js";
import { Refute } from "./Refute.js";

type Open = (no: number, among?: number[]) => void;
const Opener = createContext<Open>(() => undefined);
/** The file these findings belong to. */
const File = createContext<{ team: string; no: number } | null>(null);

export function EvidenceRoom({
  team,
  no,
  children,
}: {
  team: string;
  no: number;
  children: ReactNode;
}) {
  const claims = useQuery(claimsQuery(team, no));
  const [at, setAt] = useState<{ no: number; among: number[] } | null>(null);
  const open = useMemo<Open>(
    () =>
      (next, among = [next]) =>
        setAt({ no: next, among }),
    [],
  );
  const claim = claims.data?.claims.find((one) => one.no === at?.no);
  const place = at ? at.among.indexOf(at.no) : -1;
  const step = (by: number) => {
    const next = at?.among[place + by];
    if (at && next !== undefined) setAt({ ...at, no: next });
  };
  const file = useMemo(() => ({ team, no }), [team, no]);
  return (
    <File value={file}>
      <Opener value={open}>
        {children}
        {at && claim && (
          <Box
            open
            onClose={() => setAt(null)}
            title={`Bulgu ${claim.no}`}
            side={
              at.among.length > 1 && (
                <span className="flex items-center gap-2">
                  <span className="num text-grey-5">
                    {place + 1} / {at.among.length}
                  </span>
                  <Button size="S" label="Önceki" closed={place <= 0} onPress={() => step(-1)} />
                  <Button
                    size="S"
                    label="Sonraki"
                    closed={place >= at.among.length - 1}
                    onPress={() => step(1)}
                  />
                </span>
              )
            }
          >
            <div className="grid gap-5">
              <p className="text-lead text-paper">{claim.text}</p>
              <Finding claim={claim} />
            </div>
          </Box>
        )}
      </Opener>
    </File>
  );
}

/** "10 11 12" after a sentence. */
export function Cites({ claims }: { claims: number[] }) {
  const open = useContext(Opener);
  if (claims.length === 0) return null;
  return (
    <span className="ml-1.5 inline-flex gap-1 align-baseline">
      {claims.map((no) => (
        <BareButton
          key={no}
          label={`${W.source}: bulgu ${no}`}
          onPress={() => open(no, claims)}
          className="num text-grey-5 underline decoration-grey-4 underline-offset-3 hov:text-paper hov:decoration-paper"
        >
          {no}
        </BareButton>
      ))}
    </span>
  );
}

const CHECK_TONE: Record<WorkClaim["check"], Tone> = {
  holds: "good",
  does_not_hold: "bad",
  cannot_open: "quiet",
  unchecked: "quiet",
};
/** What became of a finding, in one word: checked, a reading of ours, or looked for and not found. */
export function CheckWord({ claim }: { claim: Pick<WorkClaim, "mark" | "check"> }) {
  if (claim.mark !== "sourced") return <Word>{W.mark[claim.mark]}</Word>;
  return <Word tone={CHECK_TONE[claim.check]}>{W.check[claim.check]}</Word>;
}

export const SOURCE_GRADE = {
  A: "İlk elden",
  B: "Güvenilir",
  C: "Orta",
  D: "Zayıf",
  E: "Güvenilmez",
  F: "Belirsiz",
};
/** The letters in one line, said where the letters stand: "A ilk elden, B güvenilir..." */
export const GRADES = Object.entries(SOURCE_GRADE)
  .map(([letter, name]) => `${letter} ${name.toLocaleLowerCase("tr")}`)
  .join(", ");
const CERTAINTY = [
  "",
  "İkinci bir kaynak da söylüyor",
  "Büyük olasılıkla doğru",
  "Olabilir",
  "Şüpheli",
  "Olası değil",
  "Değerlendirilemedi",
];

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-grey-5">{name}</dt>
      <dd className="min-w-0 text-grey-7">{children}</dd>
    </>
  );
}

/** A finding whole, without its sentence. */
export function Finding({ claim }: { claim: WorkClaim }) {
  const open = useContext(Opener);
  const file = useContext(File);
  const { source } = claim;
  return (
    <div className="grid gap-4">
      {claim.quote && (
        <blockquote className="border-l-2 border-grey-4 pl-4 text-grey-7">
          “{claim.quote}”
        </blockquote>
      )}
      <dl className="grid grid-cols-[132px_1fr] gap-x-4 gap-y-2 max-rail:grid-cols-1 max-rail:gap-y-1">
        <Row name="Denetim">
          <CheckWord claim={claim} />
          {claim.because && <span className="text-grey-6">. {claim.because}</span>}
        </Row>
        {source && (
          <Row name={W.source}>
            <a
              href={source.address}
              target="_blank"
              rel="noreferrer noopener"
              className="break-all text-paper underline decoration-grey-4 underline-offset-3 hov:decoration-paper"
            >
              {source.name}
            </a>
            <span className="text-grey-5">
              {" "}
              · {source.kind}
              {source.publishedOn && ` · yayın ${date(source.publishedOn)}`}
              {source.readOn && ` · okundu ${date(source.readOn)}`}
            </span>
          </Row>
        )}
        {(source?.grade || claim.certainty) && (
          <Row name="Kaynağın gücü">
            {[
              source?.grade &&
                `${source.grade}, ${SOURCE_GRADE[source.grade].toLocaleLowerCase("tr")}`,
              claim.certainty && CERTAINTY[claim.certainty],
            ]
              .filter(Boolean)
              .join(". ")}
          </Row>
        )}
        {claim.event && (
          <Row name="Olay">
            {claim.event.name}
            {claim.event.on && `, ${date(claim.event.on)}`}
          </Row>
        )}
        {claim.question && <Row name="Yanıtladığı soru">{claim.question.ask}</Row>}
        {claim.carries.length > 0 && <Row name="Puandaki yeri">{claim.carries.join(", ")}</Row>}
        {claim.against.length > 0 && (
          <Row name="Tersini söyleyen">
            {claim.against.map((no) => (
              <BareButton
                key={no}
                onPress={() => open(no)}
                className="mr-2 text-paper underline underline-offset-3"
              >
                Bulgu {no}
              </BareButton>
            ))}
          </Row>
        )}
      </dl>
      {file && <Refute key={claim.no} claim={claim} {...file} />}
    </div>
  );
}
