// All customers: their names, each a way into its place. What needs us today comes here (3A, the last part).

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { H1 } from "../../ui/bits.js";
import { look, press } from "../../ui/parts/state.js";
import { usePageTitle } from "../Frame.js";
import { useLook } from "../look.js";
import { CompanyMark } from "../People.js";
import { Quiet, Reading } from "../windows/bits.js";
import { customersQuery } from "./api.js";
import { ALL } from "./place.js";
import { SetupLinks } from "./setup.js";
import { O } from "./words.js";

export function Desk() {
  usePageTitle(O.all);
  useLook("light");
  const query = useQuery(customersQuery);
  return (
    <main className="mx-auto grid w-full max-w-240 content-start gap-6 px-4.5 py-6 max-rail:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <H1 className="text-title outline-none">{O.all}</H1>
        <SetupLinks />
      </div>
      {!query.data ? (
        <Reading query={query} blocks={["h-60 w-full"]} />
      ) : query.data.customers.length === 0 ? (
        <Quiet>{O.noCustomers}</Quiet>
      ) : (
        <ul className="border-t border-grey-3">
          {query.data.customers.map((one) => (
            <li key={one.short} className="border-b border-grey-2">
              <a
                href={`${ALL}/${one.short}`}
                onPointerDown={press.onPointerDown}
                className={`flex items-center gap-3 px-2 py-3 hov:bg-grey-1 prs:bg-grey-2 ${look.motion} ${look.focus}`}
              >
                <CompanyMark mark={one.mark} name={one.name} />
                <span className="min-w-0 flex-1 truncate text-lead font-medium">{one.name}</span>
                <ChevronRight
                  aria-hidden="true"
                  size={18}
                  strokeWidth={2}
                  className="flex-none text-grey-5"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
