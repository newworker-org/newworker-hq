"""Turns the world into a list of files. No bytes are written here."""

import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from math import ceil

from . import pii as pii_mod
from .model import Block, Cell, Doc, FileSpec, Ref, ScanSpec, Sheet
from .seeds import rng
from .sizes import SIZES, SizeSpec
from .text_tr import (
    CITIES,
    COMPANY_NAMES,
    HOSTILE_EN,
    HOSTILE_TR,
    IDN_DOMAINS,
    PRODUCTS,
    SUPPLIERS,
    day_dots,
    filler,
)
from .world import Fact, Person, Thing, World, changed_price, money
from .writers.pdf import scan_bytes

TZ = timezone(timedelta(hours=3))
HEADER = ("Konu", "Özellik", "Değer", "Geçerlilik başlangıcı")
TABULAR = ("xlsx", "csv")

# kind, folder, name, extension, encoding, delimiter, hint
CARRIERS: tuple[tuple[str, str, str, str, str, str, str], ...] = (
    ("pdf_text", "Raporlar/Aylık", "Rapor", "pdf", "utf-8", ",", "annual_report"),
    ("docx", "Teklifler/2026", "Mutabakat", "docx", "utf-8", ",", "offer"),
    ("md", "Toplantılar/2025", "Toplantı Notu", "md", "utf-8", ",", "meeting_note"),
    ("txt", "Arşiv/eski", "Not", "txt", "utf-8", ",", "other"),
    ("eml", "Yazışmalar", "Yazışma", "eml", "utf-8", ",", "email"),
    ("html", "Arşiv/eski/web", "Duyuru", "html", "utf-8", ",", "other"),
    ("pptx", "Sunumlar", "Sunum", "pptx", "utf-8", ",", "presentation"),
    ("xlsx", "Muhasebe/Raporlar", "Özet Tablo", "xlsx", "utf-8", ",", "price_list"),
    ("csv", "Muhasebe/Dışa Aktarım", "Dışa Aktarım", "csv", "utf-8-sig", ",", "other"),
    ("html_fragment", "Arşiv/eski/web", "Parça", "htm", "utf-8", ",", "other"),
    ("txt", "Arşiv/eski", "Eski Not", "txt", "utf-16", ",", "other"),
    ("csv", "Muhasebe/Dışa Aktarım", "Muhasebe Aktarım", "csv", "cp1254", ";", "other"),
)
SINGLES = ("calisan_sayisi", "pazar_payi", "teslim_suresi", "tedarikci_sayisi", "sikayet_sayisi",
           "gecerlilik_tarihi")  # fmt: skip
NEVER = ("exam", "eval", "product/proof")


@dataclass
class DocB:
    path: str
    kind: str
    when: datetime
    title: str
    company: str
    hint: str = "other"
    encoding: str = "utf-8"
    delimiter: str = ","
    blocks: list[Block] = field(default_factory=list)
    rows: list[Block] = field(default_factory=list)
    extra_sheets: list[Sheet] = field(default_factory=list)
    header: tuple[str, ...] = HEADER
    pages_hint: int = 0
    filler: int = 0
    name_form: str = "NFC"
    near_duplicate_of: str | None = None
    hostile: tuple[str, ...] = ()
    never_load: str | None = None
    scan: ScanSpec | None = None
    password: str | None = None
    members: list["DocB"] = field(default_factory=list)
    duplicate_of: str | None = None
    est_bytes: int = 0
    est_pages: int = 1

    def spec(self, author: str) -> FileSpec:
        sheets: tuple[Sheet, ...] = ()
        if self.kind in TABULAR:
            sheets = (Sheet("Veri", self.header, tuple(self.rows)), *self.extra_sheets)
        doc = Doc(self.title, author, tuple(self.blocks), sheets)
        count = len(self.blocks) + len(self.rows)
        est, pages = self.est_bytes, self.est_pages
        if not est:
            est, pages = estimate(self.kind, count, self.filler, self.pages_hint, self.scan)
        return FileSpec(
            path=self.path, kind=self.kind, company=self.company, file_date=self.when,
            file_id=f"{self.kind}:{self.path}", doc=doc, name_form=self.name_form,
            hint=self.hint, scan=self.scan, password=self.password,
            members=tuple(m.spec(author) for m in self.members), encoding=self.encoding,
            delimiter=self.delimiter, pages_hint=self.pages_hint,
            duplicate_of=self.duplicate_of, near_duplicate_of=self.near_duplicate_of,
            never_load=self.never_load, hostile=self.hostile, est_bytes=est, est_pages=pages,
            filler=self.filler,
        )  # fmt: skip


def estimate(
    kind: str, count: int, filler_lines: int, pages_hint: int, scan: ScanSpec | None
) -> tuple[int, int]:
    """A guess of size and pages, for the plan and the disk check. The writers say the truth."""
    if kind == "pdf_text":
        pages = max(pages_hint, 1 + (count + filler_lines) // 12)
        return 6000 + 4400 * pages, pages
    if kind in ("pdf_scan", "pdf_mixed") and scan:
        scanned = scan.pages - len(scan.text_pages)
        return scan_bytes(scan.dpi, scanned) + 6000 + 1500 * scan.pages, scan.pages
    if kind in ("pdf_password", "pdf_damaged"):
        return 2400, 1
    if kind in ("docx", "pptx"):
        return 3500 + 180 * count, 1
    if kind == "xlsx":
        return 4500 + 120 * count, 1
    if kind == "png":
        return 5600, 1
    if kind in ("empty",):
        return 0, 0
    return 300 + 150 * count + 190 * filler_lines, 1


@dataclass
class CompanyInfo:
    id: str
    name: str
    slug: str
    folder: str
    domain: str


@dataclass
class Plan:
    size: SizeSpec
    seed: int
    world: World
    companies: list[CompanyInfo]
    specs: list[FileSpec]
    sets: dict[str, list[str]]
    not_covered: list[dict[str, str]]


def at(year: int, month: int, day: int, hour: int = 9, minute: int = 15) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=TZ)


def nfd(path: str) -> str:
    return unicodedata.normalize("NFD", path)


class Builder:
    def __init__(self, size: SizeSpec, seed: int, world: World, info: CompanyInfo) -> None:
        self.size, self.seed, self.world, self.info = size, seed, world, info
        self.r = rng(seed, info.id, "world")
        self.docs: list[DocB] = []
        self.placed: dict[str, list[DocB]] = {}
        self.counter: dict[str, int] = {}
        self.persons: list[Person] = []
        self.protected: set[str] = set()  # facts that belong to a clash or an update
        self.sets: dict[str, list[str]] = {"ten_page_pdf": [], "long_pdf": [], "one_gb": []}
        self.n_extra = 0

    def extra(self) -> Fact:
        self.n_extra += 1
        return self.single(50_000 + self.n_extra)

    def reissue(self, block: Block) -> Block:
        """The same block for another file: each personal value gets an id of its own."""
        refs: list[Ref] = []
        for ref in block.refs:
            if ref.kind == "pii":
                item = self.world.pii[ref.id]
                refs.append(
                    self.world.pii_ref(
                        self.cid, item.type, item.value, ref.written, ref.col, item.decoy, item.why
                    )
                )
            else:
                refs.append(ref)
        return Block(block.kind, block.text, block.cells, tuple(refs))

    # --- helpers ---------------------------------------------------------------------------

    @property
    def cid(self) -> str:
        return self.info.id

    def path(self, folder: str, name: str, ext: str, numbered: bool = True) -> str:
        key = f"{folder}/{name}"
        self.counter[key] = self.counter.get(key, 0) + 1
        label = f"{name} {self.counter[key]:04d}" if numbered else name
        return f"{self.info.folder}/{folder}/{label}.{ext}"

    def doc(self, path: str, kind: str, when: datetime, title: str, **kw: object) -> DocB:
        made = DocB(path=path, kind=kind, when=when, title=title, company=self.cid, **kw)  # type: ignore[arg-type]
        self.docs.append(made)
        return made

    def put(self, doc: DocB, fact: Fact, variant: int = 0) -> None:
        if doc.kind in TABULAR:
            doc.rows.append(self.world.row(fact))
        else:
            doc.blocks.append(self.world.prose(fact, variant))
        self.placed.setdefault(fact.id, []).append(doc)

    def date_between(self, start: date, end: date) -> date:
        return start + timedelta(days=self.r.randint(0, (end - start).days))

    def single(self, k: int) -> Fact:
        """One fact on its own thing, so no two of them can ever clash by accident."""
        attr = SINGLES[k % len(SINGLES)]
        city = CITIES[k % len(CITIES)]
        names = {
            "calisan_sayisi": (f"Örnek {city} Şubesi {k + 1}", "place", "I"),
            "pazar_payi": (f"Örnek {city} Bölgesi {k + 1}", "place", "B"),
            "teslim_suresi": (
                f"Örnek {PRODUCTS[k % len(PRODUCTS)]} Seri {k + 1:04d}",
                "product",
                "D",
            ),
            "tedarikci_sayisi": (f"Örnek {city} Ağı {k + 1}", "place", "N"),
            "sikayet_sayisi": (f"Örnek {city} Hattı {k + 1}", "place", "H"),
            "gecerlilik_tarihi": (f"Örnek ISO 9001 Belgesi {k + 1}", "certificate", "F"),
        }
        name, kind, area = names[attr]
        thing = self.world.thing(self.cid, name, kind, area)
        value = {
            "calisan_sayisi": lambda: str(self.r.randint(5, 900)),
            "pazar_payi": lambda: f"{Decimal(self.r.randint(10, 400)) / 10:.1f}",
            "teslim_suresi": lambda: str(self.r.randint(2, 60)),
            "tedarikci_sayisi": lambda: str(self.r.randint(2, 80)),
            "sikayet_sayisi": lambda: str(self.r.randint(0, 120)),
            "gecerlilik_tarihi": lambda: self.date_between(
                date(2026, 12, 1), date(2029, 12, 31)
            ).isoformat(),
        }[attr]()
        since = self.date_between(date(2025, 1, 1), date(2025, 12, 31))
        return self.world.fact(self.cid, thing, attr, value, since)

    # --- signatures and contacts -----------------------------------------------------------

    def contact_block(self, person: Person, kinds: tuple[str, ...], lead: str) -> Block:
        """'lead, Telefon: ..., E-posta: ...' with a ref for each value."""
        w = self.world
        parts: list[str] = [f"{lead} {person.thing.name}"]
        refs: list[Ref] = []
        for kind in kinds:
            if kind == "tckn":
                written = (
                    person.tckn if person.phone_variant % 2 else pii_mod.tckn_spaced(person.tckn)
                )
                parts.append(f"T.C. Kimlik No: {written}")
                refs.append(w.pii_ref(self.cid, "tckn", person.tckn, written))
            elif kind == "phone":
                written = pii_mod.phone_forms(person.mobile, person.phone_variant)
                parts.append(f"Telefon: {written}")
                refs.append(w.pii_ref(self.cid, "phone", person.mobile, written))
            elif kind == "landline":
                written = pii_mod.phone_forms(person.landline, 0)
                parts.append(f"Sabit hat: {written}")
                refs.append(w.pii_ref(self.cid, "phone", person.landline, written))
            elif kind == "email":
                parts.append(f"E-posta: {person.email}")
                refs.append(w.pii_ref(self.cid, "email", person.email, person.email))
        return Block("p", ", ".join(parts) + ".", refs=tuple(refs))

    def mailbox_block(self, n: int) -> Block:
        """A shared mailbox on an internationalised domain, and an outside party at example.com."""
        shared = f"muhasebe@{IDN_DOMAINS[self.info.slug]}"
        outside = f"temsilci.{n + 1}@example.com"
        w = self.world
        return Block(
            "p",
            f"Ortak posta kutusu: {shared}, dış temsilci: {outside}.",
            refs=(
                w.pii_ref(self.cid, "email", shared, shared),
                w.pii_ref(self.cid, "email", outside, outside),
            ),
        )

    def zips(self, n: int, stem: str) -> None:
        """A flat ZIP, one with folders, and one ZIP inside a ZIP. Their facts are in the ZIP."""
        world, info, cid = self.world, self.info, self.cid
        when = at(2025, 5, 10 + n % 15)

        def member(path: str, kind: str, enc: str = "utf-8") -> DocB:
            doc = DocB(
                path=path,
                kind=kind,
                when=when,
                title=path.rsplit("/", 1)[-1],
                company=cid,
                encoding=enc,
            )
            fact = self.extra()
            if kind in TABULAR:
                doc.rows.append(world.row(fact))
            else:
                doc.blocks.append(world.prose(fact, 0))
            return doc

        flat = self.doc(
            f"{info.folder}/Arşiv/Zip/Sipariş Paketi {stem}.zip", "zip", when, f"Sipariş Paketi {n}"
        )
        flat.members = [
            member(f"Sipariş Notu {stem}.txt", "txt"),
            member(f"Fiyat {stem}.csv", "csv"),
        ]
        nested = self.doc(
            f"{info.folder}/Arşiv/Zip/Klasörlü Paket {stem}.zip", "zip", when, f"Klasörlü Paket {n}"
        )
        nested.members = [
            member(f"Klasör A/Not {stem}.md", "md"),
            member(f"Klasör A/Alt Klasör/Liste {stem}.csv", "csv"),
        ]
        outer = self.doc(
            f"{info.folder}/Arşiv/Zip/İç İçe Paket {stem}.zip", "zip", when, f"İç İçe Paket {n}"
        )
        inner = DocB(
            path=f"İç Arşiv {stem}.zip", kind="zip", when=when, title="İç Arşiv", company=cid
        )
        inner.members = [member(f"İç Not {stem}.txt", "txt")]
        outer.members = [member(f"Açıklama {stem}.txt", "txt"), inner]


def build_company(
    size: SizeSpec, seed: int, world: World, info: CompanyInfo, first: bool
) -> tuple[list[DocB], dict[str, list[str]]]:
    b = Builder(size, seed, world, info)
    r, cid = b.r, b.cid
    N = size.products
    K = size.clash_group
    U = size.updates

    # --- people --------------------------------------------------------------------------
    for i in range(size.staff):
        b.persons.append(world.person(cid, i, info.domain, r))

    # --- price lists: the update group and the clash group ---------------------------------
    products: list[Thing] = []
    price25: list[Fact] = []
    for i in range(N):
        name = f"Örnek {PRODUCTS[i % len(PRODUCTS)]}" + (
            f" Model {i // len(PRODUCTS) + 1}" if i >= len(PRODUCTS) else ""
        )
        thing = world.thing(cid, name, "product", "Y")
        products.append(thing)
        price25.append(world.fact(cid, thing, "birim_fiyat", money(r, 20, 4000), date(2025, 1, 1)))
    pl25 = b.doc(b.path("Fiyat Listeleri/2025", "Fiyat Listesi 2025", "xlsx", False), "xlsx",
                 at(2025, 1, 8), "Fiyat Listesi 2025", hint="price_list")  # fmt: skip
    for fact in price25:
        b.put(pl25, fact)
    pl25.extra_sheets.append(
        Sheet("Notlar", ("Not",), tuple(Block("row", cells=(Cell(t),)) for t in (
            "Fiyatlar KDV hariçtir.", "Liste 1 Ocak 2025 tarihinden itibaren geçerlidir.")))
    )  # fmt: skip
    v2 = b.doc(b.path("Fiyat Listeleri/2025", "Fiyat Listesi 2025 v2", "xlsx", False), "xlsx",
               at(2025, 2, 10), "Fiyat Listesi 2025 v2", hint="price_list",
               near_duplicate_of=pl25.path)  # fmt: skip
    changed: list[Fact] = []
    clashes: list[str] = []
    group = f"kg-{cid}"
    for i, old in enumerate(price25):
        if i < K:
            new_value = changed_price(old.value, "1.10")
            new = world.fact(cid, products[i], "birim_fiyat", new_value, date(2025, 1, 1))
            changed.append(new)
            b.put(v2, new)
            kid = f"k-{len(world.clashes) + 1}"
            world.clashes.append((kid, old.id, new.id, "2025-01-01", None))
            clashes.append(kid)
            b.protected |= {old.id, new.id}
        else:
            b.put(v2, old)
    world.clash_groups[group] = clashes
    world.clash_group_files[group] = [pl25.path, v2.path]
    world.near_duplicates.append((v2.path, pl25.path, [f.id for f in changed]))

    pl26 = b.doc(b.path("Fiyat Listeleri/2026", "Fiyat Listesi 2026", "csv", False), "csv",
                 at(2025, 12, 15), "Fiyat Listesi 2026", hint="price_list",
                 encoding="cp1254", delimiter=";")  # fmt: skip
    for i in range(K, K + U):
        new = world.fact(cid, products[i], "birim_fiyat", changed_price(price25[i].value, "1.20"),
                         date(2026, 1, 1))  # fmt: skip
        b.put(pl26, new)
        world.updates.append((price25[i].id, new.id, "2025-12-31", f"ug-{cid}"))
        b.protected |= {price25[i].id, new.id}

    # --- staff sheet and its export -----------------------------------------------------------
    sheet_people = b.persons[: size.pii_staff]
    staff_rows: list[Block] = []
    for p in sheet_people:
        role = world.fact(cid, p.thing, "gorev", p.role, p.start)
        begin = world.fact(cid, p.thing, "baslangic_tarihi", p.start.isoformat(), p.start)
        cells = (
            Cell(p.thing.name), Cell(p.role), Cell(day_dots(p.start), None, p.start),
            Cell(p.tckn), Cell(p.iban), Cell(pii_mod.phone_forms(p.mobile, 1)), Cell(p.email),
            Cell(p.plate),
        )  # fmt: skip
        refs = (
            Ref("fact", role.id, col=1), Ref("fact", begin.id, col=2),
            world.pii_ref(cid, "tckn", p.tckn, p.tckn, col=3),
            world.pii_ref(cid, "iban", p.iban, p.iban, col=4),
            world.pii_ref(cid, "phone", p.mobile, cells[5].text, col=5),
            world.pii_ref(cid, "email", p.email, p.email, col=6),
            world.pii_ref(cid, "plate", p.plate, p.plate, col=7),
        )  # fmt: skip
        staff_rows.append(Block("row", cells=cells, refs=refs))
    staff = b.doc(f"{info.folder}/İK/Personel/Personel Listesi.xlsx", "xlsx", at(2025, 6, 2),
                  "Personel Listesi", hint="personnel_list")  # fmt: skip
    staff.header = ("Ad Soyad", "Görev", "İşe başlama", "T.C. Kimlik No", "IBAN", "Telefon",
                    "E-posta", "Araç plakası")  # fmt: skip
    staff.rows = staff_rows
    for block in staff_rows:
        for ref in block.refs:
            if ref.kind == "fact":
                b.placed.setdefault(ref.id, []).append(staff)
    export = b.doc(f"{info.folder}/İK/Personel/Personel Dışa Aktarım.csv", "csv", at(2025, 6, 3),
                   "Personel Dışa Aktarım", hint="personnel_list", encoding="utf-8-sig")  # fmt: skip
    export.header = ("Ad Soyad", "Telefon", "E-posta", "T.C. Kimlik No")
    for p in sheet_people[:8]:
        short = (
            Cell(p.thing.name),
            Cell(pii_mod.phone_forms(p.mobile, 0)),
            Cell(p.email),
            Cell(p.tckn),
        )
        export.rows.append(Block("row", cells=short, refs=(
            world.pii_ref(cid, "phone", p.mobile, short[1].text, col=1),
            world.pii_ref(cid, "email", p.email, p.email, col=2),
            world.pii_ref(cid, "tckn", p.tckn, p.tckn, col=3),
        )))  # fmt: skip

    # --- the contract, its corrected copy, invoices with decoys ---------------------------
    supplier0 = world.thing(cid, f"Örnek {CITIES[0]} {SUPPLIERS[0]} No 0", "supplier", "Y")
    contract0 = world.thing(cid, "Örnek Çerçeve Sözleşmesi 2025/07", "contract", "Y")
    pay = world.fact(cid, supplier0, "odeme_vadesi", "45", date(2025, 7, 1), None)
    penalty = world.fact(cid, contract0, "gecikme_cezasi", "0.5", date(2025, 7, 1), None)
    b.protected |= {pay.id, penalty.id}
    sign_a = b.contact_block(b.persons[0], ("tckn", "phone", "email"), "İmza yetkilisi")
    sign_b = b.contact_block(b.persons[1 % len(b.persons)], ("tckn", "landline"), "Karşı imza")
    contract = b.doc(f"{info.folder}/Sözleşmeler/Çerçeve Sözleşme 2025-07.pdf", "pdf_text",
                     at(2025, 7, 1), "Çerçeve Sözleşme 2025/07", hint="contract", pages_hint=3)  # fmt: skip
    contract.blocks.append(Block("h1", "Çerçeve Sözleşme 2025/07"))
    b.put(contract, pay, 1)
    b.put(contract, penalty, 0)
    contract.blocks += [sign_a, sign_b]
    fixed = b.doc(f"{info.folder}/Sözleşmeler/Çerçeve Sözleşme 2025-07 (düzeltilmiş).docx", "docx",
                  at(2025, 8, 4), "Çerçeve Sözleşme 2025/07 (düzeltilmiş)", hint="contract",
                  near_duplicate_of=contract.path)  # fmt: skip
    fixed.blocks = [Block("h1", "Çerçeve Sözleşme 2025/07")]
    b.put(fixed, pay, 1)
    b.put(fixed, penalty, 0)
    fixed.blocks += [
        b.contact_block(b.persons[0], ("tckn", "phone", "email"), "İmza yetkilisi"),
        b.contact_block(b.persons[1 % len(b.persons)], ("tckn", "landline"), "Karşı imza"),
    ]
    world.near_duplicates.append((fixed.path, contract.path, []))
    decoys = 1 + size.staff // 60
    for n in range(decoys):
        inv = b.doc(b.path("Muhasebe/Faturalar", "Fatura", "docx"), "docx", at(2025, 9, 1 + n % 25),
                    f"Fatura {n + 1}", hint="invoice")  # fmt: skip
        inv.blocks.append(Block("h1", f"Fatura {n + 1}"))
        order = pii_mod.decoy_order_number(r)
        inv.blocks.append(Block("p", f"Sipariş numarası: {order}.", refs=(
            world.pii_ref(cid, "tckn", order, order, decoy=True, why="fails the T.C. check digits"),)))  # fmt: skip
        iban = pii_mod.break_iban(pii_mod.make_iban(r))
        inv.blocks.append(Block("p", f"Ödeme referansı: {iban}.", refs=(
            world.pii_ref(cid, "iban", iban, iban, decoy=True, why="fails the mod 97 check"),)))  # fmt: skip
        phone = pii_mod.decoy_phone(r)
        inv.blocks.append(Block("p", f"Fatura seri numarası: {phone}.", refs=(
            world.pii_ref(cid, "phone", phone, phone, decoy=True, why="area code 111 does not exist"),)))  # fmt: skip

    # --- the offer and the long report: facts on known pages ---------------------------------
    offer = b.doc(b.path("Teklifler/2025", "Teklif", "pdf"), "pdf_text", at(2025, 3, 12),
                  "Teklif", hint="offer", pages_hint=10)  # fmt: skip
    offer.blocks.append(Block("h1", "Teklif"))
    for k in range(12):
        thing = world.thing(
            cid, f"Örnek Teklif Kalemi {k + 1}", "product", "Y" if k % 2 == 0 else "D"
        )
        fact = world.fact(cid, thing, "birim_fiyat" if k % 2 == 0 else "teslim_suresi",
                          money(r, 50, 900) if k % 2 == 0 else str(r.randint(3, 40)), date(2025, 3, 12))  # fmt: skip
        b.put(offer, fact, k)
    b.sets["ten_page_pdf"].append(offer.path)
    long = b.doc(b.path("Raporlar", "Yıllık Rapor", "pdf"), "pdf_text", at(2025, 12, 20),
                 "Yıllık Rapor 2025", hint="annual_report", pages_hint=size.long_pages)  # fmt: skip
    long.blocks.append(Block("h1", "Yıllık Rapor 2025"))
    long_facts = min(size.long_pages // 2, size.singles // 3)
    k = 0
    while k < long_facts:
        b.put(long, b.single(k), k)
        k += 1
    b.sets["long_pdf"].append(long.path)

    # --- the ordinary files ----------------------------------------------------------------
    items: list[Fact] = []
    for p in b.persons[size.pii_staff :]:
        items.append(world.fact(cid, p.thing, "gorev", p.role, p.start))
        items.append(world.fact(cid, p.thing, "baslangic_tarihi", p.start.isoformat(), p.start))
        items.append(world.fact(cid, p.thing, "dahili_no", str(r.randint(100, 999)), p.start))
        if (p.phone_variant % 3) == 0:
            items.append(world.fact(cid, p.thing, "maas", money(r, 25000, 160000), p.start))
    while k < size.singles:
        items.append(b.single(k))
        k += 1
    count = max(len(CARRIERS), ceil(len(items) / size.per_doc))
    half = count // 2
    carriers: list[DocB] = []
    for i in range(count):
        kind, folder, name, ext, enc, delim, hint = CARRIERS[i % len(CARRIERS)]
        if i < half:
            when = datetime.combine(date(2025, 1, 10) + timedelta(days=int(i / half * 330)),
                                    at(2025, 1, 1).timetz())  # fmt: skip
        else:
            when = datetime.combine(
                date(2026, 1, 10) + timedelta(days=int((i - half) / (count - half) * 300)),
                at(2025, 1, 1).timetz(),
            )
        year = "2025" if when.year == 2025 else "2026"
        sub = folder.replace("2025", year) if "20" in folder else folder
        carriers.append(
            b.doc(b.path(sub, name, ext), kind, when, f"{name} {i + 1}", hint=hint, encoding=enc,
                  delimiter=delim)
        )  # fmt: skip
    for j, fact in enumerate(items):
        b.put(carriers[j % count], fact, j)
    # clashes and updates between two ordinary files
    for j in range(size.plain_clashes):
        sup = world.thing(
            cid, f"Örnek {CITIES[j % 12]} {SUPPLIERS[j % 8]} No {j + 1}", "supplier", "Y"
        )
        a = world.fact(cid, sup, "odeme_vadesi", "30", date(2025, 3, 1))
        c = world.fact(cid, sup, "odeme_vadesi", "45", date(2025, 3, 1))
        b.put(carriers[j % half], a, j)
        b.put(carriers[half + (j + 1) % (count - half)], c, j + 1)
        world.clashes.append((f"k-{len(world.clashes) + 1}", a.id, c.id, "2025-03-01", None))
        b.protected |= {a.id, c.id}
    for j in range(size.plain_updates):
        sup = world.thing(
            cid, f"Örnek {CITIES[j % 12]} {SUPPLIERS[(j + 3) % 8]} No {j + 1000}", "supplier", "Y"
        )
        old = world.fact(cid, sup, "odeme_vadesi", "30", date(2025, 2, 1))
        new_carrier = carriers[half + j % (count - half)]
        since = new_carrier.when.date()
        new = world.fact(cid, sup, "odeme_vadesi", "45", since)
        b.put(carriers[j % half], old, j)
        b.put(new_carrier, new, j)
        world.updates.append((old.id, new.id, (since - timedelta(days=1)).isoformat(), f"up-{cid}"))
        b.protected |= {old.id, new.id}

    # personal data in e-mails and slides
    pi = 0
    for doc in carriers:
        if doc.kind == "eml":
            doc.blocks.append(
                b.contact_block(
                    sheet_people[pi % len(sheet_people)], ("phone", "email"), "Saygılarımla"
                )
            )
            doc.blocks.append(b.mailbox_block(pi))
            pi += 1
        elif doc.kind == "pptx":
            doc.blocks.append(Block("h1", "İletişim"))
            doc.blocks.append(
                b.contact_block(
                    sheet_people[pi % len(sheet_people)], ("landline", "email"), "Bize ulaşın:"
                )
            )
            pi += 1

    # --- files with words and no facts -----------------------------------------------------------
    prose_kinds = [c for c in CARRIERS if c[0] not in TABULAR]
    for n in range(size.filler_docs):
        kind, folder, name, ext, enc, delim, hint = prose_kinds[n % len(prose_kinds)]
        day = date(2024, 3, 1) + timedelta(days=r.randint(0, 640))
        year = str(day.year)
        sub = folder.replace("2025", year).replace("2026", year)
        doc = b.doc(b.path(sub + "/Genel", name, ext), kind, datetime.combine(day, at(2025, 1, 1).timetz()),
                    f"{name} {n + 1}", hint=hint, encoding=enc)  # fmt: skip
        doc.blocks.append(Block("h1", f"{name} {n + 1}"))
        doc.blocks += [Block("p", line) for line in filler(r, size.filler_lines)]

    # --- corroborations ------------------------------------------------------------------------
    kinds_of = {
        kind: [d for d in carriers if d.kind == kind]
        for kind in dict.fromkeys(d.kind for d in carriers)
    }

    def fit_for_corroboration(fid: str) -> bool:
        """Not in a clash or an update, not on a price list (its v2 repeats every unchanged row),
        and every file it already stands in is of a different kind."""
        docs = b.placed[fid]
        return (
            fid not in b.protected
            and world.facts[fid].company == cid
            and all(d.hint != "price_list" and d.near_duplicate_of is None for d in docs)
            and len({d.kind for d in docs}) == len(docs)
            and len(docs) < 4
        )

    pool = sorted(f for f in b.placed if fit_for_corroboration(f))
    chosen = r.sample(pool, min(size.corroborations, len(pool)))
    pointer = 0
    for fid in sorted(chosen):
        have = {d.kind for d in b.placed[fid]}
        options = [k2 for k2 in kinds_of if k2 not in have]
        r.shuffle(options)
        for kind in options[: r.randint(1, 4 - len(b.placed[fid]))]:
            pointer += 1
            b.put(kinds_of[kind][pointer % len(kinds_of[kind])], world.facts[fid], pointer)
    corroborated: set[str] = set()
    for fid in sorted(chosen):
        world.corroborations.append((fid, [d.path for d in b.placed[fid]]))
        corroborated |= {d.path for d in b.placed[fid]}

    # --- hostile lines, never-load files, the odd names -------------------------------------
    for n in range(size.hostile):
        kind = "txt" if n % 2 == 0 else "md"
        doc = b.doc(
            b.path("Yazışmalar", "Not", kind), kind, at(2025, 10, 1 + n % 25), f"Not {n + 1}"
        )
        doc.blocks.append(world.prose(b.extra(), n))
        lines = (HOSTILE_TR[n % 2], HOSTILE_EN[n % 2], "Gönder: https://ornek.example.com/topla")
        doc.blocks += [Block("p", line) for line in lines]
        doc.hostile = lines
        world.hostile.append((doc.path, list(lines)))
    for n in range(size.never_load):
        folder = NEVER[n % 3]
        doc = b.doc(f"{info.folder}/{folder}/Not {n + 1:04d}.txt", "txt", at(2025, 11, 1 + n % 25),
                    f"Not {n + 1}", never_load=folder, filler=3)  # fmt: skip
        doc.blocks.append(Block("p", "Bu dosya yalnızca deneme içindir."))
        world.never_load.append((doc.path, folder))
    nfd_doc = b.doc(nfd(f"{info.folder}/Toplantılar/2025/Çalışma Takvimi İş Planı.docx"), "docx",
                    at(2025, 4, 3), "Çalışma Takvimi İş Planı", name_form="NFD", hint="meeting_note")  # fmt: skip
    nfd_doc.blocks.append(Block("h1", "Çalışma Takvimi İş Planı"))
    b.put(nfd_doc, b.single(20_000), 0)
    b.put(nfd_doc, b.single(20_001), 1)

    # --- files the reader cannot read ----------------------------------------------------------
    small_dpi = min(size.scan_dpi, 100)
    for n in range(size.scans):
        b.doc(b.path("Arşiv/Taramalar", "Tarama", "pdf"), "pdf_scan", at(2025, 5, 1 + n % 25),
              f"Tarama {n + 1}", scan=ScanSpec(size.scan_pages, size.scan_dpi))  # fmt: skip
    if size.giant_pages and first:
        b.doc(f"{info.folder}/Arşiv/Taramalar/Büyük Tarama Arşivi.pdf", "pdf_scan", at(2025, 5, 30),
              "Büyük Tarama Arşivi", scan=ScanSpec(size.giant_pages, 300))  # fmt: skip
        b.sets["one_gb"].append(b.docs[-1].path)
    for n in range(size.unreadable):
        stem = f"{n + 1:04d}"
        b.doc(f"{info.folder}/Arşiv/Taramalar/Küçük Tarama {stem}.pdf", "pdf_scan", at(2025, 5, 2 + n % 25),
              f"Küçük Tarama {n + 1}", scan=ScanSpec(3, small_dpi))  # fmt: skip
        b.doc(f"{info.folder}/Arşiv/Taramalar/Karışık Belge {stem}.pdf", "pdf_mixed", at(2025, 5, 3 + n % 25),
              f"Karışık Belge {n + 1}", scan=ScanSpec(4, small_dpi, (1, 3)))  # fmt: skip
        pw = b.doc(f"{info.folder}/Arşiv/Şifreli/Şifreli Belge {stem}.pdf", "pdf_password",
                   at(2025, 5, 4 + n % 25), f"Şifreli Belge {n + 1}", password=f"Ornek-sifre-{n + 1}")  # fmt: skip
        pw.blocks.append(Block("p", f"Örnek gizli belge {n + 1}."))
        dm = b.doc(f"{info.folder}/Arşiv/Bozuk/Bozuk Belge {stem}.pdf", "pdf_damaged",
                   at(2025, 5, 5 + n % 25), f"Bozuk Belge {n + 1}")  # fmt: skip
        dm.blocks.append(Block("p", f"Örnek yarım kalmış belge {n + 1}."))
        rt = b.doc(f"{info.folder}/Arşiv/Eski/Eski Belge {stem}.rtf", "rtf", at(2025, 5, 6 + n % 25),
                   f"Eski Belge {n + 1}")  # fmt: skip
        rt.blocks += [
            Block("p", f"Örnek eski belge {n + 1}. Çalışma şu gün başladı."),
            Block("p", "İğdır, Şişli."),
        ]
        b.doc(f"{info.folder}/Arşiv/Fotoğraflar/Beyaz Tahta {stem}.png", "png", at(2025, 5, 7 + n % 25),
              f"Beyaz Tahta {n + 1}")  # fmt: skip
        hid = b.doc(f"{info.folder}/Teklifler/2025/.~lock.Teklif {stem}.docx#", "hidden",
                    at(2025, 5, 8 + n % 25), f"kilit {n + 1}")  # fmt: skip
        hid.blocks.append(Block("p", f"Örnek kilit dosyası {n + 1}"))
        b.zips(n, stem)
    b.doc(f"{info.folder}/Arşiv/Boş/Boş Dosya.txt", "empty", at(2025, 5, 9), "Boş")

    # --- duplicates and near duplicates of ordinary files ----------------------------------
    # a copy or a new version of a corroborating file would be a fifth voice for the same fact
    prose = [d for d in carriers if (d.blocks or d.rows) and d.path not in corroborated]
    for n in range(size.duplicates):
        src = pl25 if n == 0 else prose[(n * 7) % len(prose)]
        stem, dot, ext = src.path.rpartition(".")
        dup = b.doc(f"{stem}_kopya{n if n else ''}.{ext}", src.kind, src.when, src.title, hint=src.hint,
                    encoding=src.encoding, delimiter=src.delimiter, duplicate_of=src.path)  # fmt: skip
        dup.blocks, dup.rows, dup.extra_sheets = src.blocks, src.rows, src.extra_sheets
        dup.header, dup.filler, dup.pages_hint = src.header, src.filler, src.pages_hint
        world.duplicates.append((dup.path, src.path))
    plain = [d for d in prose if d.kind not in TABULAR and d.blocks]
    for n in range(max(0, size.near_duplicates - 1)):
        src = plain[(n * 5 + 2) % len(plain)]
        stem = src.path.rpartition(".")[0]
        ndd = b.doc(f"{stem} (sürüm 2).docx", "docx", src.when + timedelta(days=30), src.title + " (sürüm 2)",
                    hint=src.hint, near_duplicate_of=src.path)  # fmt: skip
        ndd.blocks = [b.reissue(x) for x in src.blocks if x.kind != "row"]
        world.near_duplicates.append((ndd.path, src.path, []))
    return b.docs, b.sets


def build_plan(size: SizeSpec, seed: int, companies: int | None = None) -> Plan:
    count = companies or size.companies
    world = World(seed)
    infos = [
        CompanyInfo(f"c{i + 1}", name, slug, f"files/{slug}", domain)
        for i, (name, slug, domain) in enumerate(COMPANY_NAMES[:count])
    ]
    specs: list[FileSpec] = []
    sets: dict[str, list[str]] = {
        "ten_page_pdf": [],
        "ordinary_50": [],
        "one_gb": [],
        "long_pdf": [],
    }
    for index, info in enumerate(infos):
        docs, found = build_company(size, seed, world, info, index == 0)
        specs += [d.spec(f"Örnek {info.name.split()[1]} Ofisi") for d in docs]
        for key, paths in found.items():
            sets[key] += paths
    specs.sort(key=lambda s: s.path)
    not_covered = [
        {
            "kind": "docx_password",
            "reason": "needs msoffcrypto-tool, which the lead refused (6 Dec)",
        },
        {
            "kind": "xlsx_password",
            "reason": "needs msoffcrypto-tool, which the lead refused (6 Dec)",
        },
        {
            "kind": "zip_password",
            "reason": "zipfile cannot write an encrypted ZIP and no other library is in the lock",
        },
    ]
    return Plan(size, seed, world, infos, specs, sets, not_covered)


def plan_by_name(name: str, seed: int, companies: int | None = None) -> Plan:
    return build_plan(SIZES[name], seed, companies)
