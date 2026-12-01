// K1 trial. A fake, in-memory stand-in for our API. No network, no model.
// It mimics what Ask would give: live steps one by one, then the whole checked answer with an answer_id.

export type Source = { n: number; title: string };
export type Known = { text: string; marks: number[] };
export type Answer = { answer_id: string; known: Known[]; reading: string; sources: Source[] };

export const starters = [
  "Örnek Danışmanlık'ın en büyük riski ne?",
  "Bu ay hangi sözleşmeler bitiyor?",
  "Son toplantıda ne karar verildi?",
  "Kim hangi işi yürütüyor?",
  "Hangi bilgi eksik?",
];

const steps = ["Beyin okunuyor", "3 kaynak bulundu", "Cevap kontrol ediliyor"];

let counter = 0;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Live steps arrive one at a time. Then the checked answer arrives whole, never word by word. */
export async function ask(
  question: string,
  onStep: (step: string) => void,
  pace = 400,
): Promise<Answer> {
  for (const step of steps) {
    await wait(pace);
    onStep(step);
  }
  await wait(pace);
  counter += 1;
  return {
    answer_id: `ans_${String(counter).padStart(4, "0")}`,
    known: [
      { text: `"${question}" için sözleşme dosyasında iki hüküm var.`, marks: [1] },
      { text: "Ödeme tarihi her ayın beşinde.", marks: [1, 2] },
      { text: "Yenileme için yazılı bildirim gerekiyor.", marks: [3] },
    ],
    reading: "Bildirim süresi kısa. Bu yüzden yenileme ilk iş olabilir.",
    sources: [
      { n: 1, title: "Sözleşme, madde 4" },
      { n: 2, title: "Ödeme planı" },
      { n: 3, title: "Toplantı notu, 12 Kasım" },
    ],
  };
}
