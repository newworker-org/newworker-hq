// Dates inside fact text read as dates ("2022-07-15" becomes "15 Tem 2022"). Only what is drawn on the screen is
// changed: the stored text keeps its ISO form.

const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** Every whole ISO day in the text, written as "15 Tem 2022". A number that is not a real day stays as it was. */
export function readDates(text: string): string {
  return text.replace(
    /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\dT:-])/g,
    (whole, y: string, m: string, d: string) => {
      const month = Number(m);
      const day = Number(d);
      const real = new Date(Date.UTC(Number(y), month - 1, day));
      if (month < 1 || month > 12 || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day)
        return whole;
      return `${day} ${AYLAR[month - 1]} ${y}`;
    },
  );
}
