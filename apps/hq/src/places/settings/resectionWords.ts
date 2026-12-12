// The words of a re-sort's refusals (S3.3), apart from the screen so Geçmiş and Alanlar can say them too.

import { ApiFailure } from "../../api/client.js";
import { dollars } from "./Package.js";

/** The word a refused call came back with: the contract's own, or the one the service wrote (over_cap, busy, ...). */
export function wordOf(error: unknown): string {
  if (!(error instanceof ApiFailure)) return "no_answer";
  return error.said?.error ?? error.code;
}

/** Dollars always with two places, as a cap is written: "2,00 $". */
export const dollars2 = (x: number) => `${x.toFixed(2).replace(".", ",")} $`;

/** What a refusal says, in plain Turkish: what went wrong, what to do. `price` is the new price, `cap` the job's cap, when known. */
export function refusalWords(word: string, price?: number, cap?: number): string {
  switch (word) {
    case "over_cap":
      return `Yeni fiyat${price === undefined ? "" : ` ${dollars(price)}`}${cap === undefined ? " bu iş için konan üst sınırı aşıyor" : `; bu iş için üst sınır ${dollars2(cap)}`}. Önizleme başlamadı, para harcanmadı. Bilgi sayısı arttığı için fiyat yükselmiş olabilir.`;
    case "busy":
      return "Bu Beyinde başka bir önizleme sürüyor. O bitince yeniden deneyin.";
    case "no_price":
    case "no_card":
      return "Bu iş için fiyat ya da ajan kartı tanımlı değil. Önizleme başlamadı, para harcanmadı.";
    case "stale":
      return "Alanlar bu taslaktan sonra değişti. Bu taslak uygulanamaz. Yeni bir taslak yapın.";
    case "not_draft":
      return "Bu taslak daha önce çalıştı. Yeni bir taslak yapın.";
    case "not_ready":
      return "Bu önizleme uygulanamaz: hazır değil ya da zaten uygulandı. Sayfayı yenileyin.";
    case "set_changed":
      return "Önizlemeden sonra bazı bilgiler değişti, taşınamıyor. Hiçbir şey taşınmadı. Yeni bir önizleme yapın.";
    case "copy_failed":
      return "Uygulamadan önce Beynin yedeği alınamadı. Hiçbir şey taşınmadı. Yeniden deneyin.";
    case "not_applied":
      return "Bu önizleme uygulanmamış ya da zaten geri alınmış.";
    case "undo_expired":
      return "Geri alma süresi (30 gün) bitti. Bu artık geri alınamaz.";
    case "undo_stale":
      return "Alanlar uygulamadan sonra yeniden değişti. Bu artık geri alınamaz.";
    case "brain_archived":
      return "Bu Beyin arşivde. Alanları değiştirmek için önce arşivden çıkarın.";
    case "not_allowed":
      return "Bunu yalnız kurucular yapabilir.";
    default:
      return "Olmadı. Yeniden deneyin.";
  }
}
