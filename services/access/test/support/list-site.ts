// An invented site for the list reader (task R1.1): "Örnek Franchise A.Ş." with 200 offices in 8 provinces, 20 a
// page, whose page links repeat rows after page 5 (as a real list did), and a province filter. Shared by the plain
// test and the round's database test.

import type { PageRead } from "../../src/work/list-reader.js";

export const SITE = "https://ornek-franchise.example";
export const PROVINCES = [
  "adana",
  "ankara",
  "antalya",
  "bursa",
  "istanbul",
  "izmir",
  "kocaeli",
  "mersin",
];
export const OFFICES = Array.from({ length: 200 }, (_, i) => ({
  name: `Örnek Ofis ${String(i + 1).padStart(3, "0")}`,
  province: PROVINCES[i % PROVINCES.length] as string,
  slug: `ornek-ofis-${i + 1}`,
}));
const PER_PAGE = 20;

const shell = (
  body: string,
) => `<!doctype html><html><head><title>Ofislerimiz | Örnek Franchise</title></head>
<body><header><nav><ul class="menu"><li><a href="/">Ana sayfa</a></li><li><a href="/ofislerimiz">Ofislerimiz</a></li>
<li><a href="/danismanlarimiz">Danışmanlarımız</a></li><li><a href="/hakkimizda">Hakkımızda</a></li></ul></nav></header>
<main>${body}</main><footer><ul><li>Gizlilik</li><li>KVKK</li><li>İletişim &amp; adres</li></ul></footer></body></html>`;

const card = (o: (typeof OFFICES)[number]) =>
  `<div class="office-card col"><h3>${o.name}</h3><p>${o.province.toUpperCase()} &middot; Tel: 0212 000 00 00</p><a href="/ofis/${o.slug}">Detay</a></div>`;

const bar = (path: string, pages: number, filter = "") =>
  `<ul class="pagination">${Array.from(
    { length: pages },
    (_, i) => `<li><a href="${path}?${filter}page=${i + 1}">${i + 1}</a></li>`,
  ).join("")}<li><a href="${path}?${filter}page=2">»</a></li></ul>`;

const select = `<form method="get" action="/ofislerimiz"><select name="il"><option value="">Tümü</option>${PROVINCES.map(
  (p) => `<option value="${p}">${p}</option>`,
).join("")}</select><button>Ara</button></form>`;

/** The site as it answers: page N of the whole list repeats page N-5 after page 5; a province shows all its offices. */
export function site(url: string): PageRead {
  const u = new URL(url);
  if (u.pathname === "/") {
    return shell(
      `<h1>Örnek Franchise A.Ş.</h1><p>Türkiye'nin her yerinde.</p><a href="/ofislerimiz">Tüm ofislerimizi görün</a><a href="/danismanlarimiz">Danışmanlarımız</a>`,
    );
  }
  if (u.pathname !== "/ofislerimiz") return null;
  const il = u.searchParams.get("il");
  const n = Number(u.searchParams.get("page") ?? "1");
  if (il) {
    const mine = OFFICES.filter((o) => o.province === il);
    return shell(
      `<h1>Ofislerimiz</h1>${select}<p>${mine.length} ofis bulundu</p><div class="row">${mine.map(card).join("")}</div>`,
    );
  }
  const shown = n > 5 ? n - 5 : n; // the bug of the real list: pages after 5 repeat the first ones
  const rows = OFFICES.slice((shown - 1) * PER_PAGE, shown * PER_PAGE);
  return shell(
    `<h1>Ofislerimiz</h1>${select}<p>Toplam 200 ofis</p><div class="row">${rows.map(card).join("")}</div>${bar("/ofislerimiz", 10)}`,
  );
}
