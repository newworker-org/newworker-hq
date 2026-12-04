// Ekipler and Kurallar: places in the top bar whose pages come in a later set. A quiet page says so.

import { H1, useTitle } from "../ui/bits.js";

function Soon({ name }: { name: string }) {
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
