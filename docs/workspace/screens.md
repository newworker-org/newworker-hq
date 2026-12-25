# The screens

Base address `/c/alan`. For each: who opens it, what they decide, what stands there first, what comes on a press. Words in quotes are the words on the screen; `<…>` comes from data. The look is [design/workspace.md](../../design/workspace.md), the calls are [docs/contracts/workspace.md](../contracts/workspace.md).

## The frame
Bar, 48 px: the company's logo and name; the way ("Marka Araştırma / Örnek Kahve"); "Ara" (Ctrl K: companies, runs, pages, findings); the switch "Çalışma alanı | İş birliğimiz"; the person.
Menu, 224 px: Genel bakış, Onaylar (count, yellow when above 0), Hafıza, Kayıtlar. **Ekipler:** each team with its product's mark, name, and "2 çalışıyor" only while something runs; "Ekip ekle". **Sistem:** the five products with their marks, the ones at work in their colour, the others grey. Foot: Yönetim (Kullanım, Kişiler, Bağlantılar, Ayarlar).
While the first set-up is open, one line under the bar: "Kurulum: 3 / 5 adım" with "Devam et".

## 1 Genel bakış `/`
*Everyone, each morning. Decides: what do I do first?*
1. Panel "Sizi bekleyenler": rows with face, the question in one line, the team, how long, "İncele". At most 5, then "Tümü (9)". Empty: "Sizi bekleyen bir şey yok."
2. Panel "Ekipler": a row for each team: mark and name, what runs, files this month of the plan, money of the limit, the last result, and the button "Çalışma başlat". The only place on this page where work starts.
3. Panel "Son olaylar": 6 lines, "Kayıtlar" opens all.
No field to type in, no tiles, no team's action by name.

## 2 Onaylar `/onaylar`
*Decider. Decides each one, fast.* Left 380 px: the list, by team when there is more than one, the oldest first; "Yanıtlananlar" below. Right: the open one: face, the question at 20 px, why it is asked, the team's advice, up to six facts, "Dosyayı aç". Foot: the answers as buttons, the main one first, each with what it leads to in one line under it. One that asks for a reason opens a field in place. After an answer: the next one opens, and a line says what was done with "Geri al" where it can be undone. Keys J K to move, Enter to open.

## 3 Hafıza `/hafiza`
*Manager. Decides what the teams may believe.* Panel "Önerilenler" first when there are any: the sentence, where it was learned, "Kabul et", "Düzelt", "Reddet". Then the table: the sentence, kind (Kural, Varsayım, Tercih, Öğrenilen), where it holds (Tüm ekipler, a team, a company), from whom, used in how many runs, date. Filters left. A row opens a window: the text to edit, its history, "Yürürlükten kaldır". Button "Kayıt ekle".

## 4 Kayıtlar `/kayitlar`
*Manager, when something must be traced.* Table: time, who, what, on whom, team. Filters left (who, kind, team), search, "CSV indir". A row leads to the thing.

## 5 Ekip `/ekipler/:team`
Head: the product's mark, the team's name, "Sürüm 15 · 24.12.2026", the button "Çalışma başlat". Tabs: Genel bakış, `<cases>`, Çalışmalar, Çıktılar, Performans, Yapılandırma.

**5a Genel bakış.** *Decides: does the line flow, and where is it stuck?*
1. Panel "Süreç": the stages side by side, one strip, hairlines between: name, how many stand in it now (20 px), "bu ay 42 geldi, 26 geçti". A press opens the cases of that stage. Under it, for the gate of a stage, its name; a press opens the gate's settings.
2. "Sizi bekleyenler" and "Süren çalışmalar" side by side. A running one shows its stage "Denetim 5 / 9", its time, its money of its limit.
Nothing else.

**5b `<cases>` `/dosyalar`.** *Decides: which one next?* Filters left with counts (Aşama, Sonuç, Sektör). Search. Table: face and name (sector under it), stage, score "78 / 70" with its bar, evidence (Güçlü, Yeterli, Zayıf, with read / required), the strongest reason, last look. Sorted by "Önce karar bekleyen, sonra puan".

**5c Çalışmalar.** Table: no, company, goal, state in a word with the stage, started, time, cost of limit, who. Filter by state.

**5d Çıktılar.** Table of finished reports: face, title, verdict, findings that hold, the decision taken, date. A row opens the report.

**5e Performans.** *Manager, once a week. Decides: is it worth its money, and what do I change?*
1. Four figures in one strip: Biten dosya, Dosya başına maliyet, Doğrulanan bulgu, Kararla uyum. Each with the period before and "Nasıl sayılır".
2. "Kapılar": a table: gate, came, passed, stopped, asked, the first reason. Bars in the row.
3. "Maliyet": by week (bars) and by stage (table), side by side.
4. "Öneri ve karar": what the team advised, what people decided, how often. Rows that differ open their cases.
5. "Kaynak verimi": family, pages read, pages shut, findings, findings that hold.
6. "Kalite testleri": test, what it asks, result, target. Not run yet: "Henüz ölçülmedi".

**5f Yapılandırma.** See 8.

## 6 A company's page `/ekipler/:team/dosyalar/:no`
Head: logo 40, name, sector, site, stage. At the right the answers of what waits (two buttons and "…"), or "Yeniden araştır". Tabs: Karar özeti, Bulgular, Puan, Sorular, Kaynaklar, Geçmiş. Button "Raporu aç".

**6a Karar özeti.** *Decider, one minute. Decides: do we go?* One column of 760 beside one of 360.
Left: the verdict at 20 px. "Neden": at most three sentences, each with its sources. "Karşı görüş": one sentence. "Bilinmeyen": one, with the points it would move. "Öneri": the service, whom to call, the first sentence, "Kopyala".
Right: the score: 28 px figure, the line, five parts with bars. Under it "Kapılar": each gate with a tick and what was measured. Under it "Kanıt": read of required, "Kaynaklar" opens.
Nothing below the fold at 1536 x 730 but the end of the second column.

**6b Bulgular.** Parts left with counts. Findings as rows: number, sentence, a word for the check (Doğrulandı, Yanlış, Açılamadı, Yorum, Bulunamadı), grade, date. A row opens in place: the words on the page, the address, why the checker says so, what rests on it, what says the opposite. Filter: check, "Puanı taşıyanlar".

**6c Puan.** The calculation. For each part a table of its signals: the question, the answer, points of points, why, sources, and "sayılmadı" with the reason. A signal opens its three levels. Below: "Durdurma kuralları". At the top "Sonucu ne değiştirir": the smallest moves, those that cross the line first.

**6d Sorular.** Every question with its answer or why there is none, by part. "Yalnız siz yanıtlayabilirsiniz" gets a button "Yanıtla".

**6e Kaynaklar.** The places by family: read, not there, the site does not allow it, did not open, a person looks, not needed, not reached. Above: "Gerekli 41 yerden 36’sı okundu". Then the pages, with address, day, findings.

**6f Geçmiş.** The log of this company, and its runs.

## 7 Rapor `/ekipler/:team/dosyalar/:no/rapor`
*A partner who was not there. Reads two minutes, then trusts it or asks.* A document: contents left, 720 px column, the sources of a sentence at the right margin when pointed at, below it on a phone. Logo and name, the verdict, date, version. "Özet" at most five lines, answer first. The score in one row of parts. Then the parts of the team's file: a lead sentence, then lines; tables where things are compared. "Karşı görüş", "Bilinmeyenler", "Kaynaklar" (a numbered list with grade and day), "Nasıl yapıldı" (questions, pages, shut pages, findings, checked, cost, time). Buttons: "PDF indir" (print, on paper colours), "Bulguları indir (CSV)", "Bağlantıyı kopyala".

## 8 Start and configuration, one language
The same nine sections, the same rows. In a start they change this run. In the configuration they change the team.

**Start `/ekipler/:team/baslat`.** *Decider. Decides: on whom, how deep, where it stops, how much.* Left (760): sections as folds. Right (320, stays): "Çalışma planı": the companies, the stages in order with the gates and where it stops for you, time from to, cost from to, limit, changes against the default; the button "Başlat"; below it, in one line, what will happen first.
Closed, each section says its default in one line. Changed: "Değiştirildi", and "Varsayılana dön".
1. **Kapsam:** open at the start. The way (Tek marka, Liste, from the team's modes), name and site, or a pasted list; what is known already, what is on the never list, said at once under the row.
2. **Hizmetler:** for which of your services it is judged.
3. **Sorular ve derinlik:** Ön bakış, Standart, Derin with what each asks and costs. "Tüm sorular (33)" opens the table by part: question, how old an answer may be, which signal reads it; must ones are fixed. "Soru ekle".
4. **Kaynaklar:** families with "8 / 11 açık"; opens to places. Closed ones say why.
5. **Kapılar ve onaylar:** a table: gate, what must hold (numbers to edit), "Geçerse" (devam et, bana sor), "Kalırsa" (durdur, bana sor, sonraya bırak, bir kez onar), who answers. Fixed gates show a lock and why.
6. **Puanlama:** the line, the parts and their points, a part opens its signals and their levels. The sum stands beside it and must be 100.
7. **Varsayımlar:** what the team believes about your company: "Doğru", "Düzelt", "Kullanma". Unconfirmed ones first.
8. **Sınırlar:** money of a run, what happens at the limit, the month.
9. **Çıktılar:** what it makes.

**Yapılandırma.** The nine sections as a list left, one open at the right, and three more: "Ajanlar" (who does what, with which tools, which stage; to read), "Durdurma kuralları", "Sürümler". Top line while there is a draft: "Taslak: 3 değişiklik" with "Dene", "Yayımla", "Vazgeç". "Dene" counts all finished cases again with the draft and shows who moves over or under the line, and what cannot be known without a new run. "Yayımla" asks for one sentence why. "Sürümler": number, date, who, why, changes, files made with it, "Bu sürüme dön".

## 9 A run `/ekipler/:team/calismalar/:id`
*Whoever started it. Decides: let it go on, or stop.* Head: "Çalışma 128 · Örnek Kahve", state in a word, time, "3,10 / 6 $", "Durdur". One table of stages and gates in order: name, who works, what came out, calls, pages, time, cost. A gate is a thinner row with a tick, a cross or "Size soruyor". A stage opens in place: its steps, one line each, with the address of a page; a gate opens its checks with what was measured. At the right "Plan": version, changes, limit, who. A run that asks shows the approval above the table.

## 10 Sistem `/sistem/:product`
*An owner, now and then. Decides: what else could this do for us?* The five products in a list left; right one: its name, one sentence, "Etkin" with its teams, or "Bu alanda etkin değil". Then "Burada nereye bağlanır": two to four lines counted from this workspace ("9 soruyu yalnız kendi kayıtlarınız yanıtlayabilir"), each leading to the place. One button: "Görüşme iste" (a request in İş birliğimiz).

## 11 Ekip ekle `/ekip-ekle`
The teams that can be added, as a table: name, product, what it takes, what it gives, state. "Görüşme iste".

## 12 Yönetim
**Kullanım:** the month's money by team with its limit, by day, the runs that cost most. **Kişiler:** name, role, last seen; what each role may do; "Kişi davet et". **Bağlantılar:** what is connected and what it is for. **Ayarlar:** name, logo, time zone, the look (koyu; açık later: not drawn until it works).

## 13 Kurulum `/kurulum`
*The first manager, once, ten minutes.* Steps left, one question a page. 1 "Şirketiniz": name, site, logo. 2 "Bildiklerimiz": the assumptions, one after another: "Doğru", "Düzelt", "Yanlış". 3 "Çalışmayacaklarınız": clients of today and the never list. 4 "Kapılar ve sınırlar": the gates with their defaults, the month's money. 5 "Kişiler": who starts and who decides. 6 "İlk çalışma": one company, with the plan beside it. It can be left and gone on with. Nothing of it is lost.

## 14 Giriş `/c/giris`, `/c/davet/:token`
One column in the middle: our mark, "Giriş", the address, "Kod gönder"; then six digits. An invitation names who invites and to what. Wrong, late, used: a sentence and what to do.
