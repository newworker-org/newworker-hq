"""Ligature letters become plain letters. Made-up "Örnek" text only."""

from pathlib import Path

from record_service.reader import read_file
from record_service.reader.tidy import tidy


def test_the_seven_ligatures_become_their_letters() -> None:
    assert tidy("ﬀ ﬁ ﬂ ﬃ ﬄ ﬅ ﬆ") == "ff fi fl ffi ffl st st"


def test_only_the_ligature_block_changes() -> None:
    other = "Örnek ² ½ Ａ ™ İ ı ǆ ŉ"  # NFKC would change most of these
    assert tidy(other) == other


def test_a_file_with_ligatures_is_read_with_plain_letters(tmp_path: Path) -> None:
    path = tmp_path / "ornek.txt"
    path.write_text("Örnek A.Ş. ﬁyat listesini aﬂ. Ödeme oﬃste yapıldı.\n", "utf-8")
    found = read_file(path)
    assert "fiyat" in found.text and "afl" in found.text and "offiste" in found.text
    assert not any(0xFB00 <= ord(c) <= 0xFB06 for c in found.text)
    assert all(p.body == found.text[p.start_char : p.end_char] for p in found.passages)
