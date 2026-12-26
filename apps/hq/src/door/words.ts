// Every sentence of the customer's door (design page 5, section 6). Plain Turkish, "siz".

export const W = {
  title: "Giriş",
  signIn: "Giriş",
  signInHelp: "E-posta adresinizi yazın. Size 6 haneli bir kod gönderelim.",
  invited: (company: string) => `${company} için davet edildiniz`,
  invitedHelp: "Davetin geldiği e-posta adresini yazın. Size 6 haneli bir kod gönderelim.",
  email: "E-posta",
  sendCode: "Kod gönder",
  badEmail: "Bu bir e-posta adresine benzemiyor.",
  // The same line for any address, known or not.
  codeSent: (email: string) =>
    `${email} adresine, kayıtlıysa, bir kod gönderdik. Kod 10 dakika geçerlidir.`,
  newCode: "Yeni kod gönder",
  newCodeIn: (seconds: number) => `Yeni kod gönder, ${seconds} sn`,
  code: "6 haneli kod",
  enter: "Giriş yap",
  otherEmail: "Başka bir adres yaz",
  codeShape: "Kod 6 rakamdır.",
  wrong:
    "Bu kod geçerli değil: yanlış yazılmış, süresi dolmuş ya da kullanılmış olabilir. Yeniden yazın ya da yeni kod isteyin.",
  // "until" is the lock's end in the viewer's own clock, "HH:MM" with its suffix (until() below).
  locked: (until: string) =>
    `Çok fazla yanlış kod. Bu adres 15 dakika kilitli. ${until} sonra yeniden deneyin.`,
  invitationGone: "Bu davet artık geçerli değil",
  invitationClosed:
    "Bu davetin süresi dolmuş ya da geri alınmış. Sizi davet eden kişiden yeni bir davet isteyin.",
  noAccess: "Bu adresin erişimi kapalı. Sizi davet eden kişiyle konuşun.",
  ended: "Oturumunuz kapandı. Yeniden giriş yapın.",
  offline: "Çevrimdışısınız. Bağlantınızı kontrol edip yeniden deneyin.",
  failed: "Şu an olmadı. Biraz sonra yeniden deneyin.",
  loading: "Açılıyor",
  brain: (name: string) => `${name} Beyni`,
  owner: "Sahip",
  member: "Üye",
  places: "Yerler",
  signOut: "Çıkış",
  notSignedOut: "Çıkış yapılamadı. Yeniden deneyin.",
  invite: "Davet et",
} as const;

// How each number is read, by its last word: the vowel and the last sound pick the ending of "-den".
const LAST_WORD: Record<number, string> = {
  0: "sıfır",
  1: "bir",
  2: "iki",
  3: "üç",
  4: "dört",
  5: "beş",
  6: "altı",
  7: "yedi",
  8: "sekiz",
  9: "dokuz",
  10: "on",
  20: "yirmi",
  30: "otuz",
  40: "kırk",
  50: "elli",
};
const lastWordOf = (n: number) => LAST_WORD[n % 10 === 0 ? (n === 0 ? 0 : n % 100) : n % 10] ?? "";

/** "14:05" → "14:05'ten", "09:30" → "09:30'dan": a clock time with its "from" ending, as it is read aloud. */
export function fromTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  // A full hour is read by its hour ("on dört"), else by its minutes ("beş").
  const word = m === 0 ? lastWordOf(h ?? 0) : lastWordOf(m ?? 0);
  const vowel = [...word].reverse().find((ch) => "aıoueiöü".includes(ch)) ?? "e";
  const back = "aıou".includes(vowel);
  const hard = "çfhkpsşt".includes(word.at(-1) ?? "");
  return `${hhmm}'${hard ? "t" : "d"}${back ? "an" : "en"}`;
}
