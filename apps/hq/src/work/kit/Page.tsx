// The page of the workspace: a title, one line of facts, at most two buttons, tabs, and what it holds. `read` keeps
// words at a width one reads well; a page of tables grows to 1600.

import type { ReactNode } from "react";
import { H1 } from "../../ui/bits.js";
import { L } from "../go.js";

const WIDE = { table: "max-w-[1600px]", read: "max-w-[1160px]" } as const;

export function Page({
  title,
  mark,
  facts,
  acts,
  tabs,
  children,
  wide = "table",
}: {
  title: string;
  /** Before the title: a product's mark, a company's logo. */
  mark?: ReactNode;
  facts?: ReactNode;
  acts?: ReactNode;
  tabs?: { items: { label: string; to: string; count?: number }[]; at: string; label: string };
  children: ReactNode;
  wide?: keyof typeof WIDE;
}) {
  return (
    <>
      <header
        data-noprint=""
        className={`px-8 max-rail:px-4 ${tabs ? "border-b border-grey-2" : ""}`}
      >
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-3 pt-5 ${tabs ? "pb-4" : ""} ${WIDE[wide]}`}
        >
          {mark}
          <div className="grid min-w-0 flex-1 gap-0.5">
            <H1 className="truncate text-title outline-none max-rail:text-head">{title}</H1>
            {facts && (
              <div className="truncate text-grey-5 max-rail:whitespace-normal">{facts}</div>
            )}
          </div>
          {acts && (
            <div className="flex flex-none items-center gap-2 max-rail:w-full max-rail:flex-wrap">
              {acts}
            </div>
          )}
        </div>
        {tabs && <PageTabs {...tabs} />}
      </header>
      <div
        className={`grid grid-cols-1 content-start gap-6 px-8 pt-6 pb-16 max-rail:px-4 max-rail:pt-4 ${WIDE[wide]}`}
      >
        {children}
      </div>
    </>
  );
}

/** The parts of one thing. The line under the open one is the product's colour. */
function PageTabs({
  items,
  at,
  label,
}: {
  items: { label: string; to: string; count?: number }[];
  at: string;
  label: string;
}) {
  return (
    <nav aria-label={label} className="-mb-px flex gap-6 overflow-x-auto [scrollbar-width:none]">
      {items.map((item) => {
        const on = item.to === at;
        return (
          <L
            key={item.to}
            to={item.to}
            here={on}
            className={`flex h-10 flex-none items-center gap-2 border-b-2 -outline-offset-2! ${on ? "border-(--p,var(--color-paper)) font-medium text-paper" : "border-transparent text-grey-6 hov:text-paper"}`}
          >
            {item.label}
            {item.count !== undefined && <span className="num text-grey-5">{item.count}</span>}
          </L>
        );
      })}
    </nav>
  );
}
