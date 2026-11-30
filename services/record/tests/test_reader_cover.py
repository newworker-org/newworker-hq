"""The cover check. Made-up "Örnek" files only. Each test fails when its rule is taken out."""

from pathlib import Path

from record_service.reader import read_file
from record_service.reader.cover import cover_of, fold, line, main, sentences_of
from record_service.reader.result import Passage, ReadResult


def write(tmp_path: Path, text: str) -> Path:
    path = tmp_path / "ornek.md"
    path.write_text(text, encoding="utf-8")
    return path


def test_a_plain_file_has_every_sentence_inside_a_passage(tmp_path: Path) -> None:
    text = "\n\n".join(
        f"# Başlık {n}\n\nÖrnek A.Ş. {n}. depoyu açtı. Dr. Örnek bunu duyurdu! Ödeme yapıldı mı?"
        for n in range(1, 60)
    )
    found = read_file(write(tmp_path, text))
    c = cover_of(found)
    assert c.sentences > 100
    assert c.inside == c.sentences
    assert c.passages > 3
    assert c.biggest_gap <= 4  # only the separators between blocks


def test_a_sentence_no_passage_holds_is_not_counted_inside() -> None:
    text = "Örnek bir cümle burada.\n\nBaşka bir cümle orada."
    found = ReadResult(
        state="parsed",
        reason=None,
        pages=(),
        text=text,
        passages=(Passage(1, 0, 23, text[:23], "ctx"),),  # the second sentence has no passage
        slow_pages=(),
        title=None,
        author=None,
        lang="tr",
        lang_sure=0.0,
        doc_date=None,
        doc_date_basis="none",
        pages_count=1,
        bytes=len(text),
        sha256=None,
        mime="text/markdown",
        encoding=None,
        cut=(),
    )
    c = cover_of(found)
    assert (c.sentences, c.inside, c.lost) == (2, 1, 1)
    assert c.gap_chars == len(text) - 23  # the text after the last passage is a gap


def test_the_fold_is_the_turkish_one() -> None:
    assert fold("IŞIK  İyi\n yer") == "ışık iyi yer"
    assert sentences_of("Bir. Iki.\n\nÜç.") != []


def test_it_prints_counts_and_never_the_text(tmp_path: Path, capsys) -> None:  # type: ignore[no-untyped-def]
    secret = "Örnek gizlicümle burada."
    path = write(tmp_path, secret)
    assert main([str(path)]) == 0
    out = capsys.readouterr().out
    assert "1 sentences" in out and "100.0 percent" in out
    assert "gizlicümle" not in out
    assert "gizlicümle" not in line("x", read_file(path))


def test_a_table_cut_between_rows_is_told_apart_from_a_loss(tmp_path: Path) -> None:
    rows = [f"| Örnek {n} | tutar {n}.250 | açıklama burada |" for n in range(120)]
    text = "Örnek tablo:\n\n" + "\n".join(rows) + ". Sonra bir cümle."
    c = cover_of(read_file(write(tmp_path, text)))
    assert c.passages >= 2
    assert c.lost == 0
