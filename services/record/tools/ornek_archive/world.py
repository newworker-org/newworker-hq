"""The truth, made first: things, facts and the personal data, before any file exists."""

import random
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from . import pii as pii_mod
from .model import Block, Cell, Ref
from .text_tr import ATTRS, FIRST, LAST, ROLES, day_dots, excel_number


@dataclass
class Thing:
    id: str
    company: str
    name: str
    type: str
    area: str


@dataclass
class Fact:
    id: str
    company: str
    thing: str
    attribute: str
    value: str
    unit: str
    area: str
    valid_from: str
    valid_to: str | None


@dataclass
class PiiItem:
    id: str
    company: str
    type: str
    value: str
    decoy: bool
    why: str | None


@dataclass
class Person:
    thing: Thing
    first: str
    last: str
    role: str
    start: date
    tckn: str
    iban: str
    mobile: str
    landline: str
    email: str
    plate: str
    phone_variant: int


@dataclass
class World:
    seed: int
    things: dict[str, Thing] = field(default_factory=dict)
    facts: dict[str, Fact] = field(default_factory=dict)
    pii: dict[str, PiiItem] = field(default_factory=dict)
    corroborations: list[tuple[str, list[str]]] = field(default_factory=list)
    updates: list[tuple[str, str, str, str]] = field(
        default_factory=list
    )  # old, new, closes, group
    clashes: list[tuple[str, str, str, str | None, str | None]] = field(default_factory=list)
    clash_groups: dict[str, list[str]] = field(default_factory=dict)  # group -> clash ids
    clash_group_files: dict[str, list[str]] = field(default_factory=dict)
    duplicates: list[tuple[str, str]] = field(default_factory=list)
    near_duplicates: list[tuple[str, str, list[str]]] = field(default_factory=list)
    never_load: list[tuple[str, str]] = field(default_factory=list)
    hostile: list[tuple[str, list[str]]] = field(default_factory=list)
    _pii_n: int = 0

    def thing(self, company: str, name: str, kind: str, area: str) -> Thing:
        assert name.startswith("Örnek"), name
        made = Thing(f"t-{len(self.things) + 1:04d}", company, name, kind, area)
        self.things[made.id] = made
        return made

    def fact(
        self, company: str, thing: Thing, attribute: str, value: str, valid_from: date,
        valid_to: date | None = None,
    ) -> Fact:  # fmt: skip
        attr = ATTRS[attribute]
        made = Fact(
            f"f-{len(self.facts) + 1:06d}", company, thing.id, attribute, value, attr.unit,
            attr.area, valid_from.isoformat(), valid_to.isoformat() if valid_to else None,
        )  # fmt: skip
        self.facts[made.id] = made
        return made

    def pii_ref(
        self, company: str, kind: str, value: str, written: str, col: int = -1,
        decoy: bool = False, why: str | None = None,
    ) -> Ref:  # fmt: skip
        self._pii_n += 1
        item = PiiItem(f"p-{self._pii_n:05d}", company, kind, value, decoy, why)
        self.pii[item.id] = item
        return Ref("pii", item.id, written, col)

    def person(self, company: str, index: int, domain: str, rng: random.Random) -> Person:
        first, last = FIRST[index % len(FIRST)], LAST[(index // len(FIRST)) % len(LAST)]
        thing = self.thing(company, f"Örnek {first} {last}", "person", "P")
        start = date(2018, 1, 1).fromordinal(date(2018, 1, 1).toordinal() + rng.randint(0, 2600))
        return Person(
            thing, first, last, ROLES[index % len(ROLES)], start,
            pii_mod.TCKN_POOL[index % len(pii_mod.TCKN_POOL)], pii_mod.make_iban(rng),
            pii_mod.make_mobile(rng), pii_mod.make_landline(rng),
            pii_mod.make_email(first, last, domain), pii_mod.make_plate(rng), index,
        )  # fmt: skip

    # --- the forms a fact takes in a file --------------------------------------------------

    def prose(self, fact: Fact, variant: int) -> Block:
        attr = ATTRS[fact.attribute]
        written = attr.written(fact.value, variant)
        template = attr.templates[variant % len(attr.templates)]
        text = template.format(thing=self.things[fact.thing].name, v=written)
        return Block("p", text, refs=(Ref("fact", fact.id, written),))

    def row(self, fact: Fact) -> Block:
        attr = ATTRS[fact.attribute]
        since = date.fromisoformat(fact.valid_from)
        num, day = attr.excel(fact.value)
        value = Cell(attr.cell_text(fact.value), num, day)
        return Block(
            "row",
            cells=(
                Cell(self.things[fact.thing].name), Cell(attr.label), value,
                Cell(day_dots(since), None, since),
            ),
            refs=(Ref("fact", fact.id, col=2),),
        )  # fmt: skip


def money(rng: random.Random, low: int, high: int) -> str:
    return f"{Decimal(rng.randint(low * 100, high * 100)) / 100:.2f}"


def changed_price(value: str, factor: str) -> str:
    return f"{(Decimal(value) * Decimal(factor)).quantize(Decimal('0.01')):.2f}"


def stored(value: str) -> str:
    return excel_number(Decimal(value))
