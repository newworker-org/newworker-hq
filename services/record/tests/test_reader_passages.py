import random
from pathlib import Path

import pytest
from reader_checks import PAGE_GAP, check_result

from record_service.reader import Limits, read_file
from record_service.reader.passages import Block, PageDraft, assemble
from record_service.reader.result import Clock

SENTENCES = [
    "Örnek A.Ş. 12.03.2025 tarihinde 1.250,75 TL ödedi.",
    "Dr. Örnek Yılmaz gecikmeyi 3. çeyrekte bildirdi.",
    "Şantiye İzmir'de açıldı!",
    "Is the Örnek bridge open?",
    "Ödeme yapılmadı; ığşİĞŞçÇöÖüÜ harfleri bozulmadı.",
    "x" * 2_000 + ".",
    "Kısa.",
    "Örnek Ltd. Şti. teklifi vb. belgeleri gönderdi ve onay bekliyor, çünkü süre doluyor.",
]


def random_blocks(rng: random.Random) -> list[Block]:
    blocks: list[Block] = []
    for _ in range(rng.randint(0, 12)):
        roll = rng.random()
        if roll < 0.2:
            blocks.append(Block("heading", f"{rng.randint(1, 9)}. Örnek Başlık", rng.randint(1, 4)))
        elif roll < 0.35:
            rows = [f"Örnek {row} | {row}.250,75 | 12.03.2025" for row in range(rng.randint(1, 90))]
            blocks.append(Block("table", "\n".join(["Ad | Tutar | Tarih", *rows]), header="Ad"))
        elif roll < 0.4:
            blocks.append(Block("text", rng.choice(["", "   ", "\n\n"])))
        else:
            joiner = rng.choice([" ", "\n", "  \n "])
            picked = [rng.choice(SENTENCES) for _ in range(rng.randint(1, 30))]
            blocks.append(Block("text", joiner.join(picked)))
    return blocks


@pytest.mark.parametrize("seed", range(150))
def test_offsets_gaps_overlaps_and_pages_hold_for_any_blocks(seed: int) -> None:
    rng = random.Random(seed)
    limits = Limits()
    drafts = [PageDraft(n, tuple(random_blocks(rng))) for n in range(1, rng.randint(1, 5) + 1)]
    text, pages, passages = assemble(drafts, "Örnek Belge", limits, Clock(60))

    assert text == PAGE_GAP.join(page.text for page in pages)
    at = 0
    for passage in passages:
        assert text[passage.start_char : passage.end_char] == passage.body
        assert passage.start_char >= at and text[at : passage.start_char].strip() == ""
        assert len(passage.body) <= limits.cap_chars
        assert passage.page is not None
        page = pages[passage.page - 1]
        assert page.start_char <= passage.start_char and passage.end_char <= page.end_char
        at = passage.end_char
    assert text[at:].strip() == ""
    # Every letter is in exactly one passage: together the passages hold all of the text.
    assert "".join("".join(p.body.split()) for p in passages) == "".join(text.split())


def read(tmp_path: Path, name: str, content: str, limits: Limits | None = None) -> list[str]:
    path = tmp_path / name
    path.write_text(content, encoding="utf-8")
    found = read_file(path, limits=limits)
    check_result(found, limits)
    assert found.state == "parsed"
    return [f"{p.context} :: {p.body}" for p in found.passages]


def paragraph(start: int, count: int) -> str:
    return " ".join(f"Örnek cümle {n} burada yer alıyor." for n in range(start, start + count))


def test_context_line_names_the_title_and_the_headings_above(tmp_path: Path) -> None:
    passages = read(
        tmp_path,
        "rapor.md",
        "# Örnek Rapor 2024\n\nÖzet burada.\n\n## 3. Bulgular\n\n### 3.2 Gecikmeler\n\n"
        "Gecikme 12 gün.\n\n## 4. Sonuç\n\nBitti.\n",
    )
    assert passages == [
        "Örnek Rapor 2024 :: # Örnek Rapor 2024\n\nÖzet burada.",
        "Örnek Rapor 2024 > 3. Bulgular > 3.2 Gecikmeler :: "
        "## 3. Bulgular\n\n### 3.2 Gecikmeler\n\nGecikme 12 gün.",
        "Örnek Rapor 2024 > 4. Sonuç :: ## 4. Sonuç\n\nBitti.",
    ]


def test_a_file_without_a_title_uses_its_name(tmp_path: Path) -> None:
    assert read(tmp_path, "örnek-not.txt", "Kısa bir not.") == ["örnek-not :: Kısa bir not."]


def test_a_file_whose_name_is_only_an_ending_still_gets_a_context(tmp_path: Path) -> None:
    assert read(tmp_path, ".notlar", "Kısa bir not.") == [".notlar :: Kısa bir not."]


def test_passages_close_at_sentence_ends_near_the_target_size(tmp_path: Path) -> None:
    passages = read(tmp_path, "uzun.txt", paragraph(1, 200))
    bodies = [passage.split(" :: ", 1)[1] for passage in passages]
    assert len(bodies) > 4
    assert all(body.startswith("Örnek cümle") and body.endswith("alıyor.") for body in bodies)
    assert all(600 <= len(body) <= 1_200 for body in bodies[:-1])


def test_a_passage_of_good_size_closes_when_a_new_paragraph_starts(tmp_path: Path) -> None:
    first, second = paragraph(1, 20), paragraph(21, 20)  # about 700 characters each
    bodies = [p.split(" :: ", 1)[1] for p in read(tmp_path, "iki.txt", f"{first}\n\n{second}")]
    assert bodies == [first, second]


def test_a_short_last_piece_joins_the_passage_before_it(tmp_path: Path) -> None:
    text = paragraph(1, 36) + " Son."  # a little over the target, with a tiny tail
    bodies = [p.split(" :: ", 1)[1] for p in read(tmp_path, "kuyruk.txt", text)]
    assert bodies == [text]
    assert 1_200 < len(text) <= 1_600


def test_a_sentence_longer_than_the_cap_is_cut_at_spaces(tmp_path: Path) -> None:
    long_sentence = " ".join(f"örnek{n}" for n in range(600)) + "."
    bodies = [p.split(" :: ", 1)[1] for p in read(tmp_path, "tek.txt", long_sentence)]
    assert len(bodies) > 3
    assert " ".join(bodies) == long_sentence


def test_a_table_that_fits_stays_whole(tmp_path: Path) -> None:
    rows = "\n".join(f"| Örnek {n} | {n}.250,75 |" for n in range(30))
    table = f"| Ad | Tutar |\n|---|---|\n{rows}"
    passages = read(tmp_path, "tablo.md", f"# Örnek Liste\n\nGiriş cümlesi.\n\n{table}\n\nSon.")
    assert passages == [
        "Örnek Liste :: # Örnek Liste\n\nGiriş cümlesi.",
        f"Örnek Liste > Ad | Tutar :: {table}",
        "Örnek Liste :: Son.",
    ]


def test_a_table_that_does_not_fit_is_cut_between_rows_and_repeats_its_header(
    tmp_path: Path,
) -> None:
    rows = [f"| Örnek Proje {n} | {n}.250,75 | 12.03.2025 |" for n in range(200)]
    table = "\n".join(["| Proje | Tutar | Tarih |", "|---|---|---|", *rows])
    passages = read(tmp_path, "buyuk.md", f"# Örnek Liste\n\n{table}\n")
    assert len(passages) > 5
    for passage in passages:
        context, body = passage.split(" :: ", 1)
        assert context == "Örnek Liste > Proje | Tutar | Tarih"
        rows_of_piece = body.removeprefix("# Örnek Liste\n\n").split("\n")
        assert all(line.startswith("|") and line.endswith("|") for line in rows_of_piece)
        assert len(body) <= 1_200 + len("# Örnek Liste\n\n")
    assert passages[0].split(" :: ", 1)[1].startswith("# Örnek Liste\n\n| Proje | Tutar |")


SMALL = Limits(min_chars=60, target_chars=120, cap_chars=160, small_chars=30)


def heading_run(rng: random.Random) -> list[Block]:
    """Headings in a row, like a table of contents, now and then with a little text."""
    blocks: list[Block] = []
    for number in range(rng.randint(1, 60)):
        words = " ".join(rng.choice(["Örnek", "bölüm", "başlığı", "için", "ad"]) for _ in range(40))
        title = f"{number}. {words[: rng.randint(1, 260)]}".strip()
        blocks.append(Block("heading", title, rng.randint(1, 4)))
        if rng.random() < 0.1:
            blocks.append(Block("text", rng.choice(SENTENCES[:5])))
    return blocks


@pytest.mark.parametrize("limits", [Limits(), SMALL], ids=["default", "small"])
@pytest.mark.parametrize("seed", range(60))
def test_no_run_of_headings_makes_a_passage_longer_than_the_cap(seed: int, limits: Limits) -> None:
    rng = random.Random(seed)
    drafts = [PageDraft(n, tuple(heading_run(rng))) for n in range(1, rng.randint(1, 3) + 1)]
    text, _, passages = assemble(drafts, "Örnek Belge", limits, Clock(60))
    assert passages
    assert all(len(passage.body) <= limits.cap_chars for passage in passages)
    assert "".join("".join(p.body.split()) for p in passages) == "".join(text.split())


@pytest.mark.parametrize("limits", [Limits(), SMALL], ids=["default", "small"])
def test_a_table_of_contents_is_cut_under_the_cap_in_markdown_and_html(
    tmp_path: Path, limits: Limits
) -> None:
    titles = [f"{n}. Örnek bölüm başlığı numara {n} için biraz daha uzun bir ad" for n in range(30)]
    markdown = "\n\n".join(f"## {title}" for title in titles) + "\n\nKısa bir paragraf."
    html = "<html><body>" + "".join(f"<h2>{title}</h2>" for title in titles) + "</body></html>"
    for name, content in [("icindekiler.md", markdown), ("icindekiler.html", html)]:
        assert len(read(tmp_path, name, content, limits)) > 1  # read() checks the cap
    # One heading longer than a small cap is cut like text.
    assert len(read(tmp_path, "uzun-baslik.md", "# " + "Örnek " * 30 + "\n\nmetin.", SMALL)) > 1


def test_smaller_limits_are_kept_too(tmp_path: Path) -> None:
    limits = Limits(min_chars=50, target_chars=100, cap_chars=140, small_chars=30)
    bodies = read(tmp_path, "kucuk.txt", paragraph(1, 50), limits)
    assert len(bodies) > 10
