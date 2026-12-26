// Sistem: the five products, what each could do in this workspace, counted from its own work, and one way to ask for a
// talk (docs/workspace/screens.md, 10). Calm: it says what is there, it does not sell.

import { type WorkSystem, workSystem } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductMark, ProductName } from "../../hub/ProductName.js";
import { Button } from "../../ui/parts/Button.js";
import { refusalOf, systemQuery, useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L, usePath } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Page } from "../kit/Page.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { useFrame } from "../Shell.js";
import { count } from "../say.js";
import { failure, W } from "../words.js";

type Product = WorkSystem["products"][number];

export function System() {
  const picked = usePath().split("/")[2];
  const system = useQuery(systemQuery);
  const current =
    system.data?.products.find((one) => one.key === picked) ??
    (picked ? null : (system.data?.products.find((one) => one.active) ?? system.data?.products[0]));
  useWay([
    { label: W.pages.system, to: at.system() },
    { label: picked ? picked : "", to: at.system(picked) },
  ]);
  return (
    <Page title={W.pages.system} wide="read">
      <Ask of={system} rows={6}>
        {({ products }) => (
          <div className="flex items-start gap-6 max-rail:grid max-rail:grid-cols-1">
            <List products={products} at_={current?.key} />
            {current ? (
              <One key={current.key} product={current} />
            ) : (
              <div className="min-w-0 flex-1 border border-grey-2 bg-grey-1">
                <Nothing line="Bu adda bir ürün yok." />
              </div>
            )}
          </div>
        )}
      </Ask>
    </Page>
  );
}

function List({ products, at_ }: { products: Product[]; at_?: string }) {
  return (
    <nav
      aria-label="Ürünler"
      className="w-56 flex-none border border-grey-2 bg-grey-1 max-rail:w-full"
    >
      {products.map((product) => {
        const on = product.key === at_;
        return (
          <L
            key={product.key}
            to={at.system(product.key)}
            here={on}
            className={`flex h-11 items-center gap-3 border-b border-grey-2 px-4 -outline-offset-2 last:border-b-0 ${on ? "bg-grey-3" : "hov:bg-grey-2"}`}
          >
            <span className="flex-1">
              {product.active ? (
                <ProductName product={product.key} />
              ) : (
                <span lang="en" className="inline-flex items-center gap-1.5 text-grey-6">
                  <ProductMark product={product.key} className="size-[.9em]" off />
                  {product.key}
                </span>
              )}
            </span>
            {product.active && <span className="lbl-plain text-grey-5">{W.active}</span>}
          </L>
        );
      })}
    </nav>
  );
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  return (
    <Panel title={title}>
      <ul className="grid gap-1.5 px-4 py-3 text-grey-7">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Panel>
  );
}

function One({ product }: { product: Product }) {
  const { can } = useFrame();
  const send = useSend<void, WorkSystem>(
    workSystem,
    () => `system/${product.key}/ask`,
    "POST",
    () => ({}),
  );
  return (
    <div data-product={product.key} className="grid min-w-0 flex-1 gap-6">
      <section aria-label={product.key} className="grid gap-3 border border-grey-2 bg-grey-1 p-5">
        <h2 className="text-title">
          <ProductName product={product.key} />
        </h2>
        <p className="max-w-140 text-lead text-grey-7">{product.does}</p>
        {product.active ? (
          <p className="text-grey-5">
            Etkin:{" "}
            {product.teams.map((team, i) => (
              <span key={team.key}>
                {i > 0 && ", "}
                <L to={at.team(team.key)} className="text-paper underline underline-offset-4">
                  {team.name}
                </L>
              </span>
            ))}
          </p>
        ) : (
          <p className="text-grey-5">Bu alanda etkin değil.</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-4">
          {product.asked ? (
            <p className="text-grey-6">
              Görüşme istendi. Yanıtı İş birliğimiz bölümünde görürsünüz.
            </p>
          ) : can.decide ? (
            <Button
              kind="main"
              label="Görüşme iste"
              loading={send.isPending}
              onPress={() => send.mutate()}
            />
          ) : (
            <p className="text-grey-5">Görüşmeyi karar verme yetkisi olanlar ister.</p>
          )}
          {send.error && (
            <p role="alert" className="text-(--nw-late-word)">
              {failure(refusalOf(send.error))}
            </p>
          )}
        </div>
      </section>
      <div className="grid grid-cols-2 gap-6 max-rail:grid-cols-1">
        <Lines title="Ne ister" lines={product.takes} />
        <Lines title="Ne verir" lines={product.gives} />
      </div>
      <Panel title="Kiminle çalışır">
        <ul>
          {product.works.map((one) => (
            <li key={one.product} className="border-b border-grey-2 last:border-b-0">
              <L
                to={at.system(one.product)}
                className="flex min-h-11 items-center gap-4 px-4 py-2 -outline-offset-2 hov:bg-grey-2 max-rail:grid max-rail:gap-1"
              >
                <span className="w-32 flex-none">
                  <ProductName product={one.product} />
                </span>
                <span className="min-w-0 flex-1 text-grey-7">{one.text}</span>
              </L>
            </li>
          ))}
        </ul>
      </Panel>
      {product.points.length > 0 && (
        <Panel title="Bu alanda">
          <ul>
            {product.points.map((point) => {
              const words = (
                <>
                  <span className="w-16 flex-none text-head font-medium text-paper tabular-nums">
                    {point.n === null ? "" : count(point.n)}
                  </span>
                  <span className="min-w-0 flex-1 text-grey-7">{point.text}</span>
                </>
              );
              const row = "flex min-h-12 items-center gap-4 px-4 py-2 -outline-offset-2";
              return (
                <li key={point.text} className="border-b border-grey-2 last:border-b-0">
                  {point.to ? (
                    <L to={point.to} className={`${row} hov:bg-grey-2`}>
                      {words}
                    </L>
                  ) : (
                    <span className={row}>{words}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}
