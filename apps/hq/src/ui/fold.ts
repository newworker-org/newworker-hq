// How the bar compares names: Turkish case, then plain Latin letters, so "Isik" finds "Işık".
// This is a copy of the rule in services/access/src/work/fold.ts (fold, then latin). The app
// never imports from a service. src/ui/fold.test.ts holds the same examples as that file.

/** The case rule for search: composed letters (NFC), then Turkish lower case. */
const fold = (text: string): string => text.normalize("NFC").toLocaleLowerCase("tr");

/** Plain Latin letters: ı becomes i, and accents go. Expects text that is already lower case. */
const latin = (lowered: string): string =>
  lowered.replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");

/** "Işık", "ışık" and "Isik" all come out as "isik". */
export const foldName = (text: string): string => latin(fold(text)).trim();
