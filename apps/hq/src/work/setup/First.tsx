// Kurulum: the first set-up of a new customer (docs/workspace/screens.md, 13). The steps at the left, one question at
// the right. Each step is kept when it is done, so the page can be left and gone on with. The answers go into the same
// draft the configuration has, and a step that changed something puts it to use.

import { type WorkConfig, type WorkSetup, workSetup } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L, useGo, useSearch } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Logo } from "../kit/Face.js";
import { Page } from "../kit/Page.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { Glyph } from "../kit/Say.js";
import { useFrame } from "../Shell.js";
import { W } from "../words.js";
import { Crew } from "./Crew.js";
import { configQuery, sentenceOf, setupQuery, useDraft, usePublish } from "./calls.js";
import { Gates } from "./Gates.js";
import { Limits } from "./Limits.js";
import { Companies } from "./Lists.js";
import { OneByOne } from "./OneByOne.js";
import { SetupRoom, useSetup } from "./Setup.js";

type Step = WorkSetup["steps"][number];
/** What each step asks. A step the service adds has its own name and no more. */
const ASKS: Record<string, string> = {
  company: "Bu bilgiler doğru mu?",
  assumptions: "Şirketiniz hakkında bunları okuduk. Doğru mu?",
  never: "Kimlerle ilgilenmeyelim?",
  gates: "Ne zaman durup size soralım, en çok ne harcayalım?",
  people: "Kim çalışma başlatır, kim karar verir?",
  first_run: "İlk çalışma hangi şirket için olsun?",
};

export function First() {
  useWay([{ label: W.pages.setup }]);
  const { can } = useFrame();
  const setup = useQuery({ ...setupQuery, enabled: can.manage });
  if (!can.manage)
    return (
      <Page title={W.pages.setup}>
        <Panel title={W.pages.setup}>
          <Nothing line="Kurulumu yalnızca yöneticiler yapar." />
        </Panel>
      </Page>
    );
  return (
    <Page title={W.pages.setup} wide="read" facts={setup.data && factsOf(setup.data.steps)}>
      <Ask of={setup} rows={8}>
        {(data) => <Steps setup={data} />}
      </Ask>
    </Page>
  );
}

const factsOf = (steps: Step[]) => {
  const left = steps.filter((one) => !one.done).length;
  return left === 0
    ? "Bütün adımlar bitti."
    : `${left} adım kaldı. Hepsi yaklaşık on dakika sürer, istediğiniz yerde bırakabilirsiniz.`;
};

function Steps({ setup }: { setup: WorkSetup }) {
  const { steps, team } = setup;
  const asked = useSearch().adim;
  const go = useGo();
  const now = steps.find((s) => s.key === asked) ?? steps.find((s) => !s.done) ?? steps[0];
  const config = useQuery({ ...configQuery(team?.key ?? ""), enabled: team !== null });
  if (!now) return <Nothing line="Kurulacak bir şey yok." />;
  const n = steps.indexOf(now);
  const open = (step: Step | undefined) => step && go.ask({ adim: step.key });
  const one = {
    ...{ setup, step: now, n: n + 1 },
    back: () => open(steps[n - 1]),
    next: () => open(steps[n + 1]),
  };
  return (
    <div className="grid items-start gap-6 side:grid-cols-[224px_minmax(0,1fr)]">
      <nav aria-label="Adımlar" className="max-side:hidden">
        <ol className="grid">
          {steps.map((step, i) => (
            <li key={step.key}>
              <L
                to={at.setup}
                search={{ adim: step.key }}
                here={step === now}
                className={`flex h-10 items-center gap-3 px-3 ${step === now ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2 hov:text-paper"}`}
              >
                <span className="num w-4 flex-none text-center text-grey-5">
                  {step.done ? <Glyph name="yes" tone="good" /> : i + 1}
                </span>
                {step.name}
                {step.done && <span className="sr-only">, bitti</span>}
              </L>
            </li>
          ))}
        </ol>
      </nav>
      {team === null ? (
        <OneStep key={now.key} {...one} />
      ) : (
        <Ask of={config} rows={8}>
          {(data) => (
            <Settings key={now.key} team={team} config={data}>
              {(put) => <OneStep {...one} put={put} />}
            </Settings>
          )}
        </Ask>
      )}
    </div>
  );
}

/** Puts what a step changed to use, then runs `then`. */
type Put = { busy: boolean; error: string | null; run: (name: string, then: () => void) => void };

function Settings({
  team,
  config,
  children,
}: {
  team: NonNullable<WorkSetup["team"]>;
  config: WorkConfig;
  children: (put: Put) => ReactNode;
}) {
  const { can } = useFrame();
  const draft = useDraft(team.key, config);
  const publish = usePublish(team.key);
  const rev = config.draft?.rev;
  const run = (name: string, then: () => void) => {
    if (Object.keys(draft.patch).length === 0 || rev === undefined) return then();
    publish.mutate(
      { note: `Kurulum: ${name}`, rev },
      {
        onSuccess: (next) => {
          draft.take(next);
          then();
        },
      },
    );
  };
  return (
    <SetupRoom
      base={config.live}
      patch={draft.patch}
      put={draft.change}
      edit={can.configure}
      once={false}
      words={{ case: "Şirket", cases: "Şirketler" }}
    >
      {children({
        busy: draft.state === "saving" || publish.isPending,
        error: draft.refused ?? (publish.error ? sentenceOf(publish.error) : null),
        run,
      })}
    </SetupRoom>
  );
}

const useDone = () =>
  useSend<string, WorkSetup>(
    workSetup,
    (key) => `setup/${key}`,
    "POST",
    () => ({}),
  );

function OneStep({
  setup,
  step,
  n,
  put,
  back,
  next,
}: {
  setup: WorkSetup;
  step: Step;
  n: number;
  put?: Put;
  back: () => void;
  next: () => void;
}) {
  const go = useGo();
  const done = useDone();
  /** A step can hold its own end back: a question of it has no answer yet. */
  const [waits, setWaits] = useState<string | null>(null);
  const { team } = setup;
  const last = step.key === "first_run";
  const earlier = setup.steps.find((one) => !one.done && one.key !== "first_run");
  const why = last && earlier ? `Önce “${earlier.name}” adımını bitirin.` : waits;
  // The answer may take this step off the page before it is told, so the way on hangs on the promise. An error is shown.
  const end = () =>
    void done.mutateAsync(step.key).then(
      () => (last ? go.to(team ? at.start(team.key) : at.home) : next()),
      () => {},
    );
  const press = () => (put ? put.run(step.name, end) : end());
  const error = put?.error ?? (done.error ? sentenceOf(done.error) : null);
  return (
    <Panel
      title={step.name}
      side={
        <span className="lbl-plain font-normal text-grey-5">
          Adım {n} / {setup.steps.length}
        </span>
      }
    >
      <div className="grid grid-cols-1 gap-5 p-4">
        <h3 className="text-head font-medium text-pretty">{ASKS[step.key] ?? step.name}</h3>
        <Body setup={setup} step={step} onWaits={setWaits} />
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-grey-2 px-4 py-3">
        {n > 1 && <Button label="Geri" onPress={back} />}
        <span role="status" className="min-w-0 flex-1 text-grey-5">
          {error ? <span className="text-(--nw-late-word)">{error}</span> : why}
        </span>
        <Button
          kind="main"
          label={last ? "İlk çalışmayı hazırla" : "Kaydet ve devam et"}
          closed={why !== null}
          loading={done.isPending || put?.busy}
          onPress={press}
        />
      </footer>
    </Panel>
  );
}

function Body({
  setup,
  step,
  onWaits,
}: {
  setup: WorkSetup;
  step: Step;
  onWaits: (why: string | null) => void;
}) {
  if (step.key === "company") return <Company company={setup.company} />;
  if (step.key === "people") return <Crew />;
  if (step.key === "first_run")
    return (
      <p className="max-w-[64ch] text-grey-6">
        Sıradaki sayfada şirketi seçersiniz. Yanında çalışmanın aşamaları, süresi ve en çok ne
        harcayacağı durur. Siz başlatmadan hiçbir şey çalışmaz.
      </p>
    );
  if (setup.team === null)
    return <Nothing line="Henüz bir ekibiniz yok. Bu adım ekip eklenince açılır." />;
  if (step.key === "assumptions") return <OneByOne onWaits={onWaits} />;
  if (step.key === "never") return <Never />;
  if (step.key === "gates")
    return (
      <div className="grid gap-6">
        <div className="[&>[data-edge]]:mb-0">
          <Gates />
        </div>
        <section className="grid gap-3">
          <h4 className="font-medium">Sınırlar</h4>
          <Limits />
        </section>
      </div>
    );
  return null;
}

/** What we have on the company. Changing it is ours to do, so a wrong line leads to us. */
function Company({ company }: { company: WorkSetup["company"] }) {
  const { sides } = useFrame();
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
        <dt className="text-grey-5">Adı</dt>
        <dd className="font-medium">{company.name}</dd>
        <dt className="text-grey-5">Sitesi</dt>
        <dd className="truncate">{company.address ?? "Bilmiyoruz"}</dd>
        <dt className="text-grey-5">Logosu</dt>
        <dd className="flex items-center gap-3">
          <Logo face={company} size="head" />
          {company.logo === null && <span className="text-grey-5">Logonuz bizde yok</span>}
        </dd>
      </dl>
      {sides.hub && (
        <div>
          <Button label="Yanlışsa bize yazın" href="/c/is-birligi?ac=talep-yeni" />
        </div>
      )}
    </div>
  );
}

function Never() {
  const { now, set } = useSetup();
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h4 className="font-medium">Bugünkü müşterileriniz</h4>
        <Companies
          list={now.clients}
          add={({ name, address }) => set({ clients: [...now.clients, { name, address }] })}
          drop={(name) => set({ clients: now.clients.filter((one) => one.name !== name) })}
        />
      </section>
      <section className="grid gap-2">
        <h4 className="font-medium">Çalışmayacağınız şirketler</h4>
        <Companies
          list={now.never}
          asks="Neden?"
          add={(one) => set({ never: [...now.never, one] })}
          drop={(name) => set({ never: now.never.filter((one) => one.name !== name) })}
        />
      </section>
    </div>
  );
}
