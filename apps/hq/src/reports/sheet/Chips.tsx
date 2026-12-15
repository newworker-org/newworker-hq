// Numbered source chips. A fact has one number in the whole sheet, in the order the sheet first names it.
// A press calls onClaims with the fact's id; "+N" calls it with the rest.

import { createContext, type ReactNode, useContext } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { WORDS } from "./words.js";

export type Cited = { number: (id: string) => number; open: (ids: string[]) => void };

export const CitedContext = createContext<Cited>({ number: () => 0, open: () => {} });

const SHOWN = 4;
const CHIP =
  "ml-1 inline-flex h-5 min-w-5 items-center justify-center bg-grey-2 px-1 align-text-bottom num font-medium text-grey-6 hov:bg-grey-3 hov:text-paper prs:bg-grey-3 prs:text-paper";

export function Chips({ claims }: { claims: readonly string[] }) {
  const cited = useContext(CitedContext);
  const rest = claims.slice(SHOWN);
  return (
    <>
      {claims.slice(0, SHOWN).map((id) => {
        const n = cited.number(id);
        return (
          <BareButton
            key={id}
            className={CHIP}
            label={WORDS.source(n)}
            data={["claim", id]}
            onPress={() => cited.open([id])}
          >
            {n}
          </BareButton>
        );
      })}
      {rest.length > 0 && (
        <BareButton
          className={CHIP}
          label={WORDS.more(rest.length)}
          onPress={() => cited.open([...rest])}
        >
          +{rest.length}
        </BareButton>
      )}
    </>
  );
}

/** A sentence with its chips at the end. */
export function Cite({ text, claims }: { text: ReactNode; claims: readonly string[] }) {
  return (
    <>
      {text}
      <Chips claims={claims} />
    </>
  );
}
