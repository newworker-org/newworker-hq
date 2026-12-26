// The pages around the teams: what is spent, who may come in, what is connected, what else newworker could do here, and
// the first set-up. Every count is of this workspace's own rows.

import {
  type WORK_PRODUCT_STATES,
  WORK_PRODUCTS,
  WORK_ROLES,
  type WorkProduct,
  type WorkRole,
} from "@hq/contracts";
import { familiesOf } from "../../customer/work/evidence.js";
import { gatesOf } from "../../customer/work/gates.js";
import { number, ROLE_NAMES, SETUP_STEPS } from "../../customer/work/words.js";
import { ownLogo } from "./faces.js";
import { namesOf } from "./names.js";
import { monthOf, runRow, runsBy, wroteFile } from "./runs.js";
import { refOf } from "./teams.js";
import { rowsOf, WorkRefused, type WorkTx } from "./tx.js";

const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });

export async function usageOf(tx: WorkTx) {
  const names = await namesOf(tx);
  const from = tx.company.monthStart;
  const month = await monthOf(tx, tx.teams);
  const ids = tx.teams.map((t) => t.productId);
  const byDay = await rowsOf<{ on: string; usd: number }>(
    tx,
    `select d.d::date as "on", coalesce(x.usd, 0)::float8 as usd
       from generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') d(d)
       left join (select s.at::date as day, round(sum(s.cost_usd), 4) as usd from case_step s join case_run r on r.id = s.run_id join customer_case c on c.id = r.case_id
                   where c.product_id = any($3::uuid[]) and s.at >= $1::date group by 1) x on x.day = d.d::date order by 1`,
    [from, tx.company.today, ids],
  );
  const runs = await rowsOf<{ id: string; product_id: string; usd: number }>(
    tx,
    `select r.id, c.product_id, sum(s.cost_usd)::float8 as usd from case_step s join case_run r on r.id = s.run_id join customer_case c on c.id = r.case_id
      where c.product_id = any($2::uuid[]) and s.at >= $1::date group by 1, 2 order by 3 desc, 1`,
    [from, ids],
  );
  const most = runs.slice(0, 10).map((r) => r.id);
  const rows = most.length > 0 ? await runsBy(tx, { ids: most }) : [];
  return {
    month: { from, to: tx.company.today, name: MONTH.format(new Date(`${from}T00:00:00Z`)) },
    teams: tx.teams.map((t) => {
      const { files, costUsd, limitUsd } = month(t);
      const n = runs.filter((r) => r.product_id === t.productId).length;
      return { ...refOf(t), ...{ runs: n, files, costUsd, limitUsd } };
    }),
    byDay,
    runs: most.flatMap((id) => {
      const r = rows.find((x) => x.id === id);
      const team = tx.teams.find((t) => t.productId === r?.product_id);
      return r && team ? [runRow(team, r, names)] : [];
    }),
  };
}

const MAY: Record<WorkRole, string[]> = {
  viewer: ["Her sayfayı okur", "Raporu indirir"],
  decider: [
    "İzleyenin yaptığı her şey",
    "Çalışma başlatır ve durdurur",
    "Kararları ve soruları yanıtlar",
    "Hafızaya bilgi önerir",
  ],
  manager: [
    "Karar verenin yaptığı her şey",
    "Ekibin ayarlarını yayımlar",
    "Harcama sınırını yükseltir",
    "Kişi davet eder, rol verir",
    "Hafızayı düzenler",
  ],
};
type Person = {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  role: WorkRole;
  lastSeen: string | null;
  you: boolean;
};
export async function peopleOf(tx: WorkTx) {
  const people = await rowsOf<Person>(
    tx,
    `select p.id, p.name, p.job_title as title, p.email, a.work_role as role,
            (select l.at from work_last_seen() l where l.their_person = p.id) as "lastSeen", p.id::text = $1 as you
       from customer_person p join customer_access a on a.their_person = p.id and a.until is null and a.work_role is not null
      where p.erased_at is null order by p.name, p.id`,
    [tx.me.person],
  );
  const invited = await rowsOf(
    tx,
    `select i.id, p.name, i.email, i.work_role as role, i.expires_at as until from hub_invitation i join customer_person p on p.id = i.their_person
      where i.used_at is null and i.revoked_at is null and i.expires_at > now() and i.work_role is not null order by i.expires_at, i.id`,
  );
  return {
    ...{ people, invited },
    roles: [...WORK_ROLES].map((key) => ({ key, name: ROLE_NAMES[key], may: MAY[key] })),
  };
}

// ---------- what else there is ----------
const ASK = (what: string) => `/c/alan/${what}`;
const pageOf = {
  product: (key: string) => ASK(`sistem/${key}`),
  team: (key: string) => ASK(`ekip-ekle/${key}`),
};
/** The pages with an open request. */
const askedFor = async (tx: WorkTx) =>
  new Set(
    (
      await tx.query<{ page: string }>(
        "select distinct page from hub_request where page like '/c/alan/%' and state <> 'done'",
      )
    ).map((r) => r.page),
  );

const DOES: Record<WorkProduct, string> = {
  newmill: "Eski dosyalarınızı okur, adlandırır ve içinde arama yapılan bir arşive çevirir.",
  newengine: "Şirketinizin bilgisini tek yerde toplar ve soruları kaynağıyla yanıtlar.",
  newshift: "Bir hedefi üstlenen ve ona ulaşana kadar çalışan ajan ekipleri kurar.",
  newfleet: "Bir ekibe büyük gelen işi yüzlerce ajana böler.",
  newkeep: "Modelleri, beyni ve ekipleri sizin seçtiğiniz yerde kuran yapay zekâ merkezidir.",
};
/** What goes into each, what comes out, and what it passes to the others: the system as one piece. */
const PARTS: Record<
  WorkProduct,
  { takes: string[]; gives: string[]; works: { product: WorkProduct; text: string }[] }
> = {
  newmill: {
    takes: ["Taranmış belgeler", "Eski teklifler ve raporlar", "Dağınık klasörler"],
    gives: ["Okunmuş ve adlandırılmış dosyalar", "Tekrarı ayıklanmış arşiv"],
    works: [{ product: "newengine", text: "Temizlenen arşivi okur ve bilgiye çevirir." }],
  },
  newengine: {
    takes: ["ERP, CRM ve stok kayıtları", "Temizlenmiş arşiv", "Biten çalışmaların bulguları"],
    gives: ["Kaynağı gösterilen yanıtlar", "Ekiplerin işe başlarken okuduğu bilgi"],
    works: [
      { product: "newmill", text: "Eski dosyaları okunur hale getirip ona verir." },
      { product: "newshift", text: "Kararlarını bu bilgiye dayandırır." },
      {
        product: "newfleet",
        text: "Dışarıda bulunamayan soruları ona sorar, bulduklarını ona bırakır.",
      },
    ],
  },
  newshift: {
    takes: ["Bir hedef ve ölçüsü", "Onay kurallarınız"],
    gives: ["Hedefe doğru her gün süren iş", "Onayınıza gelen kararlar"],
    works: [
      { product: "newengine", text: "Şirketinizi tanıması için gereken bilgiyi verir." },
      { product: "newfleet", text: "Bir ekibe büyük gelen işi üstlenir." },
    ],
  },
  newfleet: {
    takes: ["Büyük bir iş ve kapsamı", "Kapılar ve sınırlar"],
    gives: ["Her parça için denetlenmiş sonuç", "Kaynaklı rapor"],
    works: [
      { product: "newengine", text: "Bulguları saklar, sonraki çalışma sıfırdan başlamaz." },
      { product: "newshift", text: "Sonucu bir hedefe bağlar ve arkasını izler." },
    ],
  },
  newkeep: {
    takes: ["Türkiye’de size ayrılmış makineler ya da kendi binanız", "Biten kararlarınız"],
    gives: ["Her iş için seçilmiş açık modeller", "Sizin yerinizde çalışan beyin ve ekipler"],
    works: [
      { product: "newengine", text: "Beyin bu merkezde durur." },
      { product: "newshift", text: "Ekipler bu merkezdeki modellerle çalışır." },
      { product: "newfleet", text: "Büyük işler bu merkezdeki makinelerde bölünür." },
    ],
  },
};
type ProductState = (typeof WORK_PRODUCT_STATES)[number];
/**
 * How each product stands in this company, the same for everybody who asks: at work when a team of it runs here or its
 * brain is open, being set up or finished as its stages in the hub's plan say, or not here.
 */
export async function productStates(tx: WorkTx): Promise<Record<WorkProduct, ProductState>> {
  type Row = { product: string; state: string; stages: number; open: number; begun: number };
  const rows = await tx.query<Row>(
    `select p.product, p.state, count(s.id)::int as stages,
            count(s.id) filter (where s.state not in ('done', 'dropped'))::int as open, count(s.id) filter (where s.state <> 'planned')::int as begun
       from customer_product p left join hub_stage s on s.product_id = p.id and s.customer_id = p.customer_id
      where p.customer_id = current_customer() group by p.id, p.product, p.state`,
  );
  const [brain] = await tx.query<{ open: boolean }>(
    "select exists (select from customer_access where panel and until is null) as open",
  );
  const stateOf = (key: WorkProduct): ProductState => {
    if (tx.teams.some((t) => t.product === key)) return "active";
    const mine = rows.filter((r) => r.product === key);
    if (mine.length === 0) return key === "newengine" && brain?.open ? "active" : "none";
    if (mine.some((r) => r.stages > 0 && r.open > 0) || mine.some((r) => r.state === "preparing"))
      return "building";
    // A job that ended is done. What goes on after its stages is at work.
    if (key === "newmill" || mine.every((r) => r.state === "ended")) return "done";
    return "active";
  };
  return Object.fromEntries(WORK_PRODUCTS.map((k) => [k, stateOf(k)])) as Record<
    WorkProduct,
    ProductState
  >;
}
type Point = { text: string; n: number | null; to: string | null };

export async function systemOf(tx: WorkTx) {
  const [n] = await tx.query<Record<"files" | "waiting" | "pages" | "open" | "finished", number>>(
    `select (select count(*)::int from hub_file f where f.customer_id = current_customer() and f.shown) as files,
            (select count(*)::int from customer_case c join case_state s on s.case_id = c.id and s.until is null where s.kind = 'resting') as waiting,
            (select count(*)::int from case_page p where p.opened in ('content', 'part')) as pages,
            (select count(*)::int from customer_case c join case_state s on s.case_id = c.id and s.until is null where s.kind <> 'closed') as open,
            (select count(distinct r.case_id)::int from case_run r where ${wroteFile("r")}) as finished`,
  );
  if (!n) throw new Error("nothing was counted");
  const asked = await askedFor(tx);
  const states = await productStates(tx);
  const first = tx.teams[0];
  const to = (path: string) => (first ? `/ekipler/${first.key}${path}` : null);
  /** Questions the team can't answer from outside, for each product that would open them. */
  const needs = (key: WorkProduct) =>
    tx.teams.flatMap((t) => t.file.team.questions).filter((q) => q.needs === key).length;
  const closed = tx.teams
    .flatMap((t) => familiesOf(t.file.team).flatMap((f) => f.places))
    .filter((p) => p.access === "person" || p.access === "door").length;
  const gates = tx.teams.flatMap((t) => gatesOf(t.file.team)).filter((g) => !g.locked).length;
  const points: Record<WorkProduct, Point[]> = {
    newmill: [
      { text: "dosya bu alana yüklendi ve arşive alınabilir", n: n.files, to: null },
      {
        text: "soruyu ancak eski dosyalarınız yanıtlayabilir",
        n: needs("newmill"),
        to: to("/yapilandirma"),
      },
    ],
    newengine: [
      {
        text: "soruyu yalnız kendi kayıtlarınız yanıtlayabilir",
        n: needs("newengine"),
        to: to("/yapilandirma"),
      },
      {
        text: "biten dosya, şirket beyninde aranabilir bilgi olur",
        n: n.finished,
        to: to("/ciktilar"),
      },
    ],
    newshift: [
      {
        text: "ekip bu alanda çalışıyor",
        n: tx.teams.filter((t) => t.product === "newshift").length,
        to: to(""),
      },
      { text: "kapıda sınırları siz belirliyorsunuz", n: gates, to: to("/yapilandirma") },
    ],
    newfleet: [
      {
        text: "dosya beklemede ve topluca yeniden bakılabilir",
        n: n.waiting,
        to: to("/dosyalar"),
      },
      { text: "sayfa bugüne kadar sırayla okundu", n: n.pages, to: to("/performans") },
    ],
    newkeep: [
      { text: "sayfanın kaydı bugün bizim sunucumuzda duruyor", n: n.pages, to: null },
      { text: "yer giriş istediği için bugün kapalı", n: closed, to: to("/yapilandirma") },
    ],
  };
  return {
    products: WORK_PRODUCTS.map((key) => ({
      ...{ key, active: states[key] === "active", state: states[key] },
      ...{ does: DOES[key], ...PARTS[key] },
      teams: tx.teams.filter((t) => t.product === key).map(refOf),
      // A place where there is nothing of theirs to show is left out.
      points: points[key].filter((p) => p.n !== 0),
      asked: asked.has(pageOf.product(key)),
    })),
  };
}

/** The teams newworker builds. One that is here already says so by its key. */
const CATALOGUE = [
  {
    ...{ key: "marka-arastirma", name: "Marka Araştırma", product: "newshift", state: "available" },
    about:
      "Çalışabileceğiniz markaları araştırır, kanıtlar ve kimi neden şimdi aramanız gerektiğini söyler.",
    takes: ["Marka adı ve sitesi", "Hizmetleriniz"],
    gives: ["Kaynaklı rapor", "Puan ve öneri"],
  },
  {
    ...{
      key: "teklif-hazirlik",
      name: "Teklif Hazırlık",
      product: "newshift",
      state: "on_request",
    },
    about: "Gelen talebi eski teklifleriniz ve fiyatlarınızla karşılaştırıp ilk taslağı yazar.",
    takes: ["Gelen talep", "Eski teklifler", "Fiyat listesi"],
    gives: ["Teklif taslağı", "Eksik bilgi listesi"],
  },
  {
    ...{ key: "sozlesme-okuma", name: "Sözleşme Okuma", product: "newfleet", state: "on_request" },
    about:
      "Bütün sözleşmelerinizi okur, süreleri, cezaları ve yenileme günlerini tek tabloda toplar.",
    takes: ["Sözleşme dosyaları"],
    gives: ["Madde tablosu", "Yaklaşan günler"],
  },
] as const;
export async function catalogueOf(tx: WorkTx) {
  const asked = await askedFor(tx);
  const here = new Map(tx.teams.map((t) => [t.key, t.product]));
  return {
    teams: CATALOGUE.map((t) => ({
      ...t,
      // A team that is here says what product it stands under itself; the list here may not know.
      product: here.get(t.key) ?? t.product,
      state: here.has(t.key) ? "installed" : t.state,
      asked: asked.has(pageOf.team(t.key)),
    })),
  };
}

/** The request behind "Görüşme iste". Written through the sign-in's own door (work_ask, 0115). */
export function wishFor(kind: "product" | "team", key: string, note?: string) {
  const team = CATALOGUE.find((t) => t.key === key);
  const name = kind === "team" ? team?.name : WORK_PRODUCTS.find((p) => p === key);
  if (!name) throw new WorkRefused("not_found");
  const ask =
    kind === "team"
      ? `Çalışma alanımıza ${name} ekibini eklemeyi konuşmak istiyoruz.`
      : `${name} ürününün çalışma alanımızda ne yapacağını konuşmak istiyoruz.`;
  return {
    title: `${name} için görüşme isteği`,
    text: note ? `${ask}\n\n${note}` : ask,
    page: pageOf[kind](key),
  };
}

export async function connectionsOf(tx: WorkTx) {
  const [n] = await tx.query<{ pages: number; files: number }>(
    `select (select count(*)::int from case_page where opened in ('content', 'part') and at >= $1::date) as pages,
            (select count(*)::int from hub_file where customer_id = current_customer() and shown) as files`,
    [tx.company.monthStart],
  );
  const places = tx.teams.flatMap((t) => familiesOf(t.file.team).flatMap((f) => f.places));
  const waiting = places.filter((p) => p.access === "permission").length;
  const row = (
    key: string,
    name: string,
    does: string,
    state: "on" | "off" | "needs_you" | "available",
    line: string | null,
    product: WorkProduct | null = null,
  ) => ({ key, name, does, state, line, product });
  return {
    rows: [
      row(
        "web",
        "Açık web",
        "Ekipler herkese açık sayfaları okur ve kaynak gösterir.",
        tx.teams.length > 0 ? "on" : "off",
        `Bu ay ${number(n?.pages ?? 0)} sayfa okundu.`,
      ),
      row(
        "sites",
        "İzin isteyen siteler",
        "Koşulları programlara izin vermeyen siteler yazılı izinle açılır.",
        waiting > 0 ? "needs_you" : "off",
        waiting > 0 ? `${number(waiting)} yer izin bekliyor.` : "İzin bekleyen yer yok.",
      ),
      row(
        "files",
        "Dosyalarınız",
        "İş birliğimiz bölümüne yüklediğiniz dosyalar.",
        (n?.files ?? 0) > 0 ? "on" : "off",
        `${number(n?.files ?? 0)} dosya var.`,
      ),
      row(
        "erp",
        "ERP ve muhasebe",
        "Sipariş, fatura ve stok kayıtlarını beyne taşır.",
        "available",
        null,
        "newengine",
      ),
      row(
        "crm",
        "CRM",
        "Müşteri, teklif ve görüşme kayıtlarını beyne taşır.",
        "available",
        null,
        "newengine",
      ),
      row(
        "archive",
        "Eski arşiv",
        "Taranmış ve dağınık dosyaları okunur hale getirir.",
        "available",
        null,
        "newmill",
      ),
    ],
  };
}

// ---------- the first set-up ----------
export async function setupOf(tx: WorkTx) {
  const [row] = await tx.query<{ site: string | null; steps: string[] }>(
    "select c.site, array(select step from work_setup) as steps from customer c",
  );
  const done = new Set(row?.steps ?? []);
  const steps = SETUP_STEPS.map((s) => ({ ...s, done: done.has(s.key) }));
  return {
    ...{ done: steps.every((s) => s.done), steps },
    company: { name: tx.company.name, address: row?.site ?? null, logo: await ownLogo(tx) },
    team: tx.teams[0] ? refOf(tx.teams[0]) : null,
  };
}
export async function setupStep(tx: WorkTx, key: string): Promise<void> {
  const at = SETUP_STEPS.findIndex((s) => s.key === key);
  if (at === -1) throw new WorkRefused("not_found");
  const { steps } = await setupOf(tx);
  // The first run stands on everything before it. The others may be done in any order.
  if (key === "first_run" && steps.some((s, i) => i < at && !s.done)) {
    const open = steps.find((s) => !s.done)?.name ?? "";
    throw new WorkRefused("not_possible", `Önce “${open}” adımını bitirin.`);
  }
  await tx.query(
    "insert into work_setup (customer_id, step) values ($1, $2) on conflict do nothing",
    [tx.customerId, key],
  );
}
/** Until the set-up says who, what and how much, no run starts. The last step is the first run itself. */
export async function notReady(tx: WorkTx): Promise<string[]> {
  const { steps } = await setupOf(tx);
  const open = steps.find((s) => !s.done && s.key !== "first_run");
  return open ? [`Kurulum bitmeden çalışma başlamaz. Sıradaki adım: “${open.name}”.`] : [];
}
