// K1 trial page: the same conversation in three sizes. /trial?size=bar|panel|page
import { Chat, type Msg, Panel, type Size } from "./Chat.js";

const seeded: Msg[] = [
  { id: "u_0", role: "user", text: "Örnek Danışmanlık'ın en büyük riski ne?" },
  {
    id: "ans_0001",
    role: "assistant",
    steps: ["Beyin okunuyor", "3 kaynak bulundu", "Cevap kontrol ediliyor"],
    answer: {
      answer_id: "ans_0001",
      known: [
        { text: "Sözleşme dosyasında iki hüküm var.", marks: [1] },
        { text: "Ödeme tarihi her ayın beşinde.", marks: [1, 2] },
        { text: "Yenileme için yazılı bildirim gerekiyor.", marks: [3] },
      ],
      reading: "Bildirim süresi kısa. Bu yüzden yenileme ilk iş olabilir.",
      sources: [
        { n: 1, title: "Sözleşme, madde 4" },
        { n: 2, title: "Ödeme planı" },
        { n: 3, title: "Toplantı notu, 12 Kasım" },
      ],
    },
  },
];

export function Trial() {
  const q = new URLSearchParams(window.location.search);
  const initial = q.get("seed") ? seeded : [];
  const size = (q.get("size") ?? "page") as Size;
  if (size === "panel") return <Panel initial={initial} />;
  return (
    <div className="flex h-full flex-col">
      {size === "bar" && <div className="h-bar flex-none border-b border-grey-3" />}
      <div className="min-h-0 flex-1">
        <Chat size={size} initial={initial} />
      </div>
    </div>
  );
}
