// P.3: "PDF" on a report's card and in its window. The file comes as bytes and is saved under the report's number.
// Until the loop has printed it, a toast says so; nothing else on the page moves.

import { reportPdf } from "../api/client.js";
import { toasts } from "../ui/parts/Toast.js";
import { WORDS } from "./words.js";

export async function savePdf(path: string, name: string): Promise<void> {
  let got: Blob | "not_ready";
  try {
    got = await reportPdf(path);
  } catch {
    toasts.show({ line: WORDS.pdfFailed });
    return;
  }
  if (got === "not_ready") {
    toasts.show({ line: WORDS.pdfWaiting });
    return;
  }
  const url = URL.createObjectURL(got);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
