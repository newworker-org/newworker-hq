import pytest

from record_service.reader.lang import guess_lang
from record_service.reader.sentences import cut_long, sentence_spans


def split(text: str) -> list[str]:
    return [text[start:end] for start, end in sentence_spans(text)]


@pytest.mark.parametrize(
    "text",
    [
        "Dr. Örnek Yılmaz ve Prof. Dr. Örnek Demir toplantıya katıldı.",
        "Sözleşme Örnek Yapı A.Ş. Genel Müdürü tarafından imzalandı.",
        "Örnek Lojistik Ltd. Şti. İzmir şubesini kapattı.",
        "Elma, armut vb. ürünler ve çelik, bakır vs. Malzemeler depoda bekliyor.",
        "Toplam tutar 1.250,75 TL olarak hesaplandı.",
        "Teslim 12.03.2025 tarihinde yapıldı.",
        "Yılın 3. çeyreğinde ve 12. Kalkınma Planı döneminde gecikme oldu.",
        "Ayrıntı için bkz. Tablo 2 ve Sn. Örnek Kaya'nın notu (örn. Ek 3).",
        "Adres: Örnek Mah. Örnek Cad. No. 5 Kat 2, İstanbul.",
        "T.C. Örnek Bakanlığı ve M. Örnek Bey yazıyı onayladı.",
        '"Bitti." dedi ve çıktı.',
        "The U.S. office of Örnek Inc. opened, e.g. in spring, at approx. 3 p.m.",
        "Gecikme sürdü... ama sonra azaldı.",
    ],
)
def test_one_sentence_stays_whole(text: str) -> None:
    assert split(text) == [text]


def test_splits_where_sentences_really_end() -> None:
    text = (
        "İş 12.03.2025 tarihinde bitti. Tutar 1.250,75 TL. Dr. Örnek onayladı! "
        "Gecikme var mı? Hayır. Rapor 2024. Sayfada 250 satır var.\nİkinci satır şöyle: tamam."
    )
    assert split(text) == [
        "İş 12.03.2025 tarihinde bitti.",
        "Tutar 1.250,75 TL.",
        "Dr. Örnek onayladı!",
        "Gecikme var mı?",
        "Hayır.",
        "Rapor 2024.",
        "Sayfada 250 satır var.",
        "İkinci satır şöyle: tamam.",
    ]


def test_turkish_capitals_open_a_sentence() -> None:
    assert split("Bitti. İş sürüyor. Şimdi bekliyoruz. Çünkü ödeme yok. Öyle.") == [
        "Bitti.",
        "İş sürüyor.",
        "Şimdi bekliyoruz.",
        "Çünkü ödeme yok.",
        "Öyle.",
    ]


def test_list_items_are_their_own_sentences() -> None:
    text = "Yapılacaklar:\n- Örnek teklif hazırlanacak\n- fatura kesilecek\n1. Giriş\n2) kapanış"
    assert split(text) == [
        "Yapılacaklar:",
        "- Örnek teklif hazırlanacak",
        "- fatura kesilecek",
        "1. Giriş",
        "2) kapanış",
    ]


def test_a_wrapped_line_that_starts_with_an_ordinal_is_not_a_list_item() -> None:
    text = "Gecikme yılın\n3. çeyreğinde arttı."
    assert split(text) == [text]


def test_spans_hold_every_letter() -> None:
    text = "  Bir.  İki!\n\nÜç?   Dört  "
    spans = sentence_spans(text)
    covered = "".join(text[start:end] for start, end in spans)
    assert covered.replace(" ", "") == "".join(text.split())
    assert all(text[start:end] == text[start:end].strip() for start, end in spans)


def test_cut_long_prefers_a_line_break_then_a_space() -> None:
    rows = "\n".join(f"Örnek satır {number} | 1.250,75 | 12.03.2025" for number in range(40))
    pieces = [rows[start:end] for start, end in cut_long(rows, 0, len(rows), 200)]
    assert all(len(piece) <= 200 for piece in pieces)
    assert all(piece.startswith("Örnek satır") and piece.endswith("2025") for piece in pieces)
    assert "\n".join(pieces) == rows

    words = "örnek " * 100
    pieces = [words[start:end] for start, end in cut_long(words, 0, len(words), 50)]
    assert all(piece.split() == ["örnek"] * len(piece.split()) for piece in pieces)

    solid = "x" * 130
    assert [end - start for start, end in cut_long(solid, 0, 130, 50)] == [50, 50, 30]


TURKISH = (
    "Bu rapor Örnek Belediyesi için hazırlandı. Proje ile ilgili gecikmeler ve bütçe "
    "değişiklikleri aşağıda açıklanmıştır. Ancak bazı veriler henüz doğrulanmadı."
)
ENGLISH = (
    "This report was written for the Örnek council. The delays and the budget changes are "
    "explained below, but some of the figures have not been checked yet."
)


def test_language_is_found_with_a_measure_of_how_sure() -> None:
    assert guess_lang(TURKISH) == ("tr", 1.0)
    assert guess_lang(ENGLISH) == ("en", 1.0)
    lang, sure = guess_lang(TURKISH + " " + ENGLISH)
    assert lang == "unknown" and 0.5 <= sure < 0.7
    assert guess_lang("1.250,75 | 12.03.2025 | 980,00") == ("unknown", 0.0)
    assert guess_lang("") == ("unknown", 0.0)


def test_language_test_reads_capital_turkish_letters() -> None:
    assert guess_lang("İLE VE İÇİN BİR ÖRNEK. BU DA ÇOK YENİ BİR ŞEY DEĞİL.")[0] == "tr"


def test_short_text_gets_a_language_only_from_three_small_words() -> None:
    assert guess_lang("Örnek Şirket yeni bir proje için toplantı yaptı.")[0] == "tr"
    assert guess_lang("The Örnek team signed the offer for the project.")[0] == "en"
    # Two small words, or none: a name or a quote could hold them, so nothing is said.
    assert guess_lang("Örnek Ltd. signed the offer.") == ("unknown", 0.0)
    assert guess_lang("Örnek Şirket bir toplantı yaptı.") == ("unknown", 0.0)
    # Letters alone never decide.
    assert guess_lang("Işığın Çağşı Örnek") == ("unknown", 0.0)
    # Three words that split between the languages are still mixed.
    assert guess_lang("Bu is the plan")[0] == "unknown"
