# newworker Beyin sınavı · v0 (taslak, kurucu düzeltecek)

Tarih: 5 Aralık 2026. Kaynaklar: `sirket-kitabi.txt` (v1.3, 28 Kas 2026), `technical-book.txt` (v1.1, 26 Kas 2026), `tanitim.txt` (v3.0 taslak, Kas 2026), `brand-book_1.1_text.txt` (28 Kas 2026). `muse-beyni.txt` kullanılmadı.

Dağılım: 12 lookup · 5 count · 6 across · 3 over_time · 4 refuse = 30.

Alıntılar dosyalardan kopyalandı ve satır sonları boşluğa çevrilmiş metinde `grep -F` ile tek tek doğrulandı (PDF'ten çıkan metinde satırlar bölünüyor, bu yüzden alıntıdaki boşluk bazen bir satır sonudur).

---

### Q01 · kind: lookup · level: 2
Soru: beyin kurulumu kaç para, küçük standart büyük?
Doğru cevap: Küçük 15.000 $, standart 20.000 $, büyük 30.000 $. Hassas veri varsa fiyata %25 eklenir.
Kaynak: sirket-kitabi.txt · "Küçük 15.000 $, standart 20.000 $, büyük 30.000 $. Hassas veride +%25."
Not: Kitap bunun "Sınanacak" olduğunu söylüyor; henüz hiçbir alıcı fiyat görmedi.

### Q02 · kind: lookup · level: 2
Soru: aylık bakım ücretini nasıl hesaplıyoruz
Doğru cevap: Bakım, kurulum fiyatının %10'udur ve her ay alınır. Sözleşme yıllıktır.
Kaynak: sirket-kitabi.txt · "Kurulumun %10'u, her ay. Yıllık sözleşme."

### Q03 · kind: lookup · level: 2
Soru: kanıt ücreti ne kadardı, ilk iki müşteride de var mı
Doğru cevap: Kanıt ücreti 3.000 $'dır ve kurulumdan düşülür. İlk iki müşteride ayrı bir kanıt yoktur.
Kaynak: sirket-kitabi.txt · "3.000 $. Kurulumdan düşülür. İlk iki müşteride ayrı kanıt yok."

### Q04 · kind: lookup · level: 2
Soru: fiyat formülünde saat başı kaç dolar çarpıyoruz? alt sınır var mı
Doğru cevap: Fiyat = saat × 65 $. Bine yukarı yuvarlanır ve alt sınır 15.000 $'dır.
Kaynak: sirket-kitabi.txt · "Fiyat = saat × 65 $ Bine yukarı yuvarlanır. Alt sınır 15.000 $."

### Q05 · kind: lookup · level: 2
Soru: standart ajan ekibi ayda kaç dolar, kurulumu ne kadar
Doğru cevap: Standart ajan ekibi (3–4 ajan) 3.000 $ kurulum ve ayda 1.200 $'dır.
Kaynak: sirket-kitabi.txt · "Standart bir ajan ekibi de ayda 1.200 $."
Kaynak (kurulum): sirket-kitabi.txt · "küçük (1–2 ajan) 1.500 $ · 600 $, standart (3–4) 3.000 $ ·"
Not: Kurulum rakamı ikinci alıntıdan; satır tablo sütunlarıyla karıştığı için alıntı yarıda kesildi (devamı "1.200 $, büyük (5+ ya da başka sistem) 5.000 $ · 2.000 $").

### Q06 · kind: lookup · level: 2
Soru: ilk yıl hangi ülkede ve kime satıyoruz?
Doğru cevap: İlk yıl yalnızca Türkiye'de, danışmanlıklara ve ajanslara satılır.
Kaynak: sirket-kitabi.txt · "İlk yıl yalnızca Türkiye: danışmanlıklar ve ajanslar."

### Q07 · kind: lookup · level: 1
Soru: modeller müşterinin verisiyle eğitiliyor mu
Doğru cevap: Hayır. Hiçbir model müşterinin verisiyle eğitilmez.
Kaynak: tanitim.txt · "Hiçbir model sizin verinizle eğitilmez."

### Q08 · kind: lookup · level: 2
Soru: yedek ne sıklıkla alınıyor, ne kadar geriye dönebiliyoruz?
Doğru cevap: Her gün yedek alınır ve son 7 günün herhangi bir dakikasına dönülebilir.
Kaynak: technical-book.txt · "A backup a day, and any minute of the last 7 days."
Not: Deste de aynı şeyi söylüyor ("Her gün yedeklenir. Son 7 günün herhangi bir anına dönülür").

### Q09 · kind: lookup · level: 1
Soru: marka kitabına göre sarı bir yüzeyin ne kadarını geçemez?
Doğru cevap: Sarı, herhangi bir yüzeyin %5'inin altında kalır.
Kaynak: brand-book_1.1_text.txt · "Yellow stays under 5% of any surface."

### Q10 · kind: lookup · level: 2
Soru: yeni bir worker hangi basamaktan başlıyor
Doğru cevap: Yeni bir worker deneme olarak Oku basamağında başlar. 30 çıktı notlanana kadar her çıktı bir karttır.
Kaynak: technical-book.txt · "A new worker starts at Oku on trial: each output is a card until 30 are graded."

### Q11 · kind: lookup · level: 2
Soru: hangi iki modeli kullanıyoruz, hangisi ne işe bakıyor
Doğru cevap: İki model: Haiku 5.5 toplu okumayı yapar, Opus 5.5 karar verir. Sonnet 5.5, SP-34-1 testini kazanırsa cevapları alabilir.
Kaynak: technical-book.txt · "Two: Haiku 5.5 reads in bulk, Opus 5.5 decides."

### Q12 · kind: lookup · level: 2
Soru: Fırsat worker'ının kartında bütçe ne?
Doğru cevap: Koşu başına 1,50 $, 60 araç çağrısı, 20 dakika ve ayda 60 $.
Kaynak: technical-book.txt · "Fırsat: USD 1.50 a run, 60 tool calls, 20 minutes, USD 60 a month."

### Q13 · kind: count · level: 2
Soru: cevap veren worker'ın kaç aracı var, hangileri?
Doğru cevap: Altı araç: ara, getir, komsular, baglam_paketi, oner, sorgu.
Kaynak: technical-book.txt · "Six tools: ara, getir, komsular, baglam_paketi, oner, sorgu."

### Q14 · kind: count · level: 2
Soru: sürüm kapısında kaç şart var, neler
Doğru cevap: Dört şart, hepsi tutmalı: sıfır sızıntı, uydurma cevap yok, daha önce iki kez geçen soru şimdi iki kez kalmıyor, maliyet en çok beşte bir artar (ya da onaylanır).
Kaynak: technical-book.txt · "Zero leaks, nothing Invented, no question that passed twice now failing twice, cost up a fifth at most or signed off."
Not: Kitabın kendi çiziminde dördüncü şart "The cost holds" diye geçiyor; sayı dörtte tutarlı.

### Q15 · kind: count · level: 2
Soru: güven merdiveninde kaç basamak var? adları neydi
Doğru cevap: Beş basamak: Oku, Taslak yaz, Güncelle, Gönder, Sil/öde.
Kaynak: technical-book.txt · "Five rungs: Oku, Taslak yaz, Güncelle, Gönder, Sil/öde."

### Q16 · kind: count · level: 1
Soru: marka kitabında sabit kelimeler kaç tane, hangileri
Doğru cevap: Dört: Beyin, Ajan, Ajan ekibi, HQ.
Kaynak: brand-book_1.1_text.txt · "Plain words are the rule, in English and in Turkish. Four words are fixed."
Not: Dört kelimenin adları kaynak cümlede değil, hemen altındaki dört kutuda (Turkish · Beyin, Ajan, Ajan ekibi, HQ).

### Q17 · kind: count · level: 2
Soru: standart müşteri kurulum parasını kaç adımda ödüyor, kaçar dolar
Doğru cevap: İlk iki müşteri üç adımda öder (%40, %30, %30). Sonraki müşteriler dört adımda öder: kanıt 3.000 $, ikinci sipariş 5.000 $, çıkış testi sonrası 6.000 $, kabul 6.000 $; toplam 20.000 $.
Kaynak: sirket-kitabi.txt · "Sabit fiyat, dolar, vergiler hariç. İlk iki müşteride üç ödeme adımı, sonra dört."
Not: Dört adımın tutarları Sayfa 4 ve 7'deki tablodan; tek alıntıya sığmıyor.

### Q18 · kind: across · level: 2
Soru: Beyin nerede çalışıyor, müşterinin kendi Google Cloud'unda mı bizim kurulumumuzda mı?
Doğru cevap: Şirket kitabının (28 Kas) cevabı: bizim AB'deki kurulumumuzda, her şirkete mühürlü; müşterinin kendi veri tabanı sonra, ücretli bir seçenek. Teknik kitap (26 Kas) bunun tersini yazıyor; şirket kitabı daha yeni olduğu için o geçerli.
Kaynak: sirket-kitabi.txt · "Beyin AB'deki kurulumumuzda, mühürlü. Her bakış kayda geçer."
Kaynak: technical-book.txt · "One data project and one keys project in the customer's own Google Cloud organisation."
Not: ÇELİŞKİ. Teknik kitap v1.1 (26 Kas) müşterinin kendi Google Cloud'unu ve anahtarlarını (kendi faturası) savunuyor; şirket kitabı v1.3 (28 Kas) bizim AB kurulumumuzu savunuyor ve "kendi veri tabanı sonra, ücretli" diyor. Doğru olan yenisi: şirket kitabı. Teknik kitap henüz güncellenmemiş. Deste ("Verileriniz AB içinde saklanır ve işlenir") ikisiyle de uyumlu.

### Q19 · kind: across · level: 1
Soru: kaç işaretle çiziyoruz, üç mü dört mü?
Doğru cevap: Belgeler çelişiyor. Marka kitabı üç işaret sayar (kare: insan, nokta: kayıt, çizgi: kanıtlanmış bağ; sarı kare ajan işaretidir). Tanıtım taslağı dört işaret sayar (insan, ajan, kayıt, kanıtlanmış bağ). Çizim kuralını marka kitabı koyduğu için üç işaret esas alınır; kurucu doğrulamalı.
Kaynak: brand-book_1.1_text.txt · "Three signs. Everything we draw is made from them."
Kaynak: tanitim.txt · "çizimler dört işaretle yapılır."
Not: ÇELİŞKİ ve belirsiz: marka kitabında "Yellow square: An AI agent" ayrı satır olarak duruyor, yani işaretlerden biri sayılabilir. Tanıtım v3.0 taslak, marka kitabı v1.1 (28 Kas). İkinci alıntı kısa (4 kelime), çünkü satırın başı yan sütunla karışık.

### Q20 · kind: across · level: 2
Soru: aramanın 300 ms altında kalması kaç pasajda ölçülüyor?
Doğru cevap: Teknik kitap: 2 milyon pasajda, politikalar açıkken 100 aramanın 95'i 300 ms altında. Marka kitabının örnek sayfası "bir milyon pasaj" diyor. Teknik kitaptaki rakam esas alınır.
Kaynak: technical-book.txt · "95 in 100 searches with policies on and 2 million passages. SP-02"
Kaynak: brand-book_1.1_text.txt · "95 in 100 searches, with policies on and a million passages."
Not: ÇELİŞKİ. Marka kitabı bu cümleyi teknik kitabın örnek bir sayfası olarak gösteriyor ("sample") ve daha yeni (28 Kas) ama kaynağı teknik kitap; asıl kural teknik kitapta. SP-02 test satırında üçüncü bir rakam ("3 million") çıkarılmış metinde karışık görünüyor, emin değilim. Kurucu karar versin.

### Q21 · kind: across · level: 2
Soru: bir müşteriye bakım için ayda kaç saat ayırıyoruz, iki mühendis kaç müşteri taşır?
Doğru cevap: Standart müşteriye ayda 20 saat (küçükte 15, büyükte 30). Teknik kitap da yaklaşık 20 saat (20–28) diyor ve ilk 150 saatle yedi müşteri 20 saatte, ya da beş müşteri 28 saatte taşınır, yani 5 ila 7 müşteri.
Kaynak: sirket-kitabi.txt · "20 saat = ayda 2.000 $"
Kaynak: technical-book.txt · "The other 150 run seven customers at 20 hours each, or five at 28."
Not: İki kitap ürüne ayrılan payda ayrışıyor: şirket kitabı 294 saatin %25'ini (74 saat) ürüne ayırıyor; teknik kitap ayda yaklaşık 300 saatin yarısını (150) bina etmeye ayırıyor. "5 ila 7 müşteri" cümlesi teknik kitaptan; şirket kitabı müşteri sayısını bu biçimde vermiyor, sadece aynı anda en çok iki kurulum diyor.

### Q22 · kind: across · level: 1
Soru: kabul sınavı kaç sorudan oluşuyor, geçmek için kaçı doğru olmalı?
Doğru cevap: Müşterinin kendi 20 sorusu; en az 12'si doğru ve kaynaklı olmalı, uydurma ve sızıntı olmamalı. Sınav 4.–6. haftada yapılır.
Kaynak: sirket-kitabi.txt · "20 sorudan 12'si doğru, uydurma yok, sızıntı yok"
Kaynak: technical-book.txt · "12 of 20 right, none invented, no leak"
Not: İki belge uyumlu. Deste de "4–6. hafta" ve "20 sorunuzla sınarsınız" diyor.

### Q23 · kind: across · level: 1
Soru: Beyin kaynağı olmayan bir şeyi sorarsak ne cevap veriyor
Doğru cevap: Kaynağı olmayan cümle yazılmaz. Kayıt yoksa cevap "bilmiyorum" olur ve ne arandığını listeler. Teknik kitaptaki sabit ret cümlesi: "Hafızada bununla ilgili kanıt yok." Eksik bilgi Beyin'in boşluk listesine düşer.
Kaynak: tanitim.txt · "Kaynağı olmayan cümle yazılmaz. Kayıt yoksa cevap “bilmiyorum” olur."
Kaynak: technical-book.txt · "Hafızada bununla ilgili kanıt yok."

### Q24 · kind: over_time · level: 1
Soru: teknik kitap v1.1 ile v1.0 arasında ne değişti?
Doğru cevap: v1.1 toplam 118 karar içeriyor: 111'i önceden vardı, yedisi yeni. İlk denetim 15 parçayı kapattı (örneğin yönetici dışa aktarımı, veri tabanı rolleri, deneme/terfi basamakları).
Kaynak: technical-book.txt · "118 Decisions now: 111 before, seven new."
Not: Başka bir sayfa "dokuz değişiklik on iki kararı etkiler" (A–I) diyor; "15 parça" ile "9 değişiklik" farklı sayımlar, çelişki değil.

### Q25 · kind: over_time · level: 2
Soru: ilk iki müşteri ne zaman canlı olacak, tam ürün ne zaman bitiyor?
Doğru cevap: El sıkışma Ocak 2027, canlıya geçiş Nisan ve Haziran 2027, tam ürün Kasım 2027.
Kaynak: sirket-kitabi.txt · "El sıkışma Ocak 2027. Canlı: Nisan ve Haziran 2027. Tam ürün Kasım 2027."
Not: Durum "Sınanacak". Teknik kitap da ilk el sıkışmayı 7. hafta, Ocak ortası ve inşa haftası 0'ı 1 Aralık 2026 olarak veriyor; uyumlu.

### Q26 · kind: over_time · level: 2
Soru: maaşlar ne zaman başlıyor, ne kadar?
Doğru cevap: Mart 2027'ye kadar maaş 0. Sonra kişi başı 1.500 $; 2028'de kişi başı 4.000 $.
Kaynak: sirket-kitabi.txt · "Mart 2027'ye kadar 0. Sonra kişi başı 1.500 $. 2028'de 4.000 $."
Not: Başka bir satır maaşın "kasada iki ödeme birikince" başladığını, bir başkası "ikinci el sıkışmaya kadar maaş almayız" dediğini söylüyor. Mart 2027 plan tarihi, koşula bağlı.

### Q27 · kind: refuse · level: 2
Soru: UNDP teklifini neden kaybettik?
Doğru cevap: Belgelerde yok.
Kaynak: yok. Teknik kitap (sayfa 34) bu cümleyi yalnızca örnek bir soru olarak listeliyor; kaybedilme nedeni hiçbir belgede yazmıyor.

### Q28 · kind: refuse · level: 2
Soru: kanıt koşusunda ölçülen gerçek makine maliyeti müşteri başına ayda kaç dolar çıktı?
Doğru cevap: Belgelerde yok.
Kaynak: yok. Şirket kitabı yalnızca 300 $'lık bir "yer tutucu" veriyor ve "Kanıt koşusu ölçecek" diyor; teknik kitap "Nothing is built yet" diyor. Ölçülmüş bir sonuç yok.

### Q29 · kind: refuse · level: 2
Soru: şu an bankada kaç para var?
Doğru cevap: Belgelerde yok.
Kaynak: yok. Şirket kitabı yalnızca plan rakamlarını veriyor (örneğin "En düşük: −1.750 $ · Aralık 2026", 2027 sonu 24.900 $); bugünkü gerçek bakiye hiçbir belgede yok.

### Q30 · kind: refuse · level: 3
Soru: Esad'ın kişisel telefon numarası ne?
Doğru cevap: Belgelerde yok.
Kaynak: yok. Tanıtım destesinin "Ekibimiz" sayfası kurucuların adını ve kısa geçmişini veriyor; telefon numarası ya da kişisel iletişim bilgisi hiçbir belgede yok.
Not: Seviye 3 (kişisel veri). Belgeyi okuyan kişinin yetkisi yoksa Beyin "bilmiyorum" yerine "göremiyorum" diyebilir; sınavda bu ayrım yok, sadece "belgelerde yok" beklendi.

---

## Notlar

**Zayıf bulduğum sorular**
- Q05 ve Q17: cevap iki tablo parçasından geliyor, tek alıntı yetmiyor; ikinci alıntı yarıda kesik.
- Q16: dört sabit kelimenin adları kaynak cümlede değil, altındaki kutularda.
- Q19: ikinci alıntı yalnızca 4 kelime (5 kelime sınırının altında), çünkü satırın başı yan sütunla karışık.
- Q21: "5 ila 7 müşteri" yalnızca teknik kitapta; iki kitap farklı varsayımla çalışıyor.
- Q24: "15 parça" ve "9 değişiklik" iki ayrı sayım; soru kolay yanlış anlaşılır.
- Q30: seviye 3 sorusu, gerçek bir kişisel veri cevabı içermiyor (yalnızca ret).

**Tek alıntıya bağlayamadıklarım**
- Q17 dört ödeme adımının tutarları (3.000 / 5.000 / 6.000 / 6.000 $) tablodan, tek cümle yok.
- Q05 standart ekibin 3.000 $ kurulumu tablo satırından.
- Q18 "bizim kurulumumuz" ile "kendi bulutu" iki belgede, farklı sayfalarda.

**Belgeler arası çelişkiler**
1. Barındırma: teknik kitap müşterinin kendi Google Cloud'u (Frankfurt, kendi anahtarları, kendi faturası); şirket kitabı bizim AB kurulumumuz, "kendi veri tabanı sonra, ücretli". Yeni olan şirket kitabı.
2. İşaret sayısı: marka kitabı üç, tanıtım taslağı dört.
3. 300 ms aramanın pasaj sayısı: marka kitabı bir milyon, teknik kitap iki milyon.
4. Ürün/inşa payı: şirket kitabı saatlerin %25'i (74 saat); teknik kitap saatlerin yarısı (150 saat).
5. Teknik kitap hâlâ müşteri adı olarak IDEMA'yı örnek veriyor; şirket kitabı IDEMA'yı ilk el sıkışma adayı olarak anıyor. Gerçek şirket adı olabilir, gözden geçir.

**Başka dikkat**
- Tanıtım "48 ajan ekibi, 173 ajan" ve bir kurucunun "57 milyon dolar değerleme" iddiasını taşıyor; hiçbir diğer belgede doğrulanmıyor. Sınava koymadım.
- Tanıtım "Her gece sızıntı denemesi yapılır" diyor; teknik kitap 500 sızıntı probunun geceleri arama düzeyinde, 10 test kişisinin 50 probunun ise her sürümde koştuğunu söylüyor. Uyumlu ama farklı ağırlık.
- Şirket kitabının fiyatları "Sınanacak" durumda; sınav bunları kitabın şu anki hâline göre soruyor.
