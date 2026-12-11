// The text of a sign-in code mail (task C2.2). It holds the code and how long it lives, and nothing else: no Brain,
// no company, no name. No content of a Brain ever goes in a mail.

export const CODE_MAIL_MINUTES = 10;

export function codeMail(code: string): { subject: string; text: string } {
  return {
    subject: "newworker giriş kodunuz",
    text: [
      `Giriş kodunuz: ${code}`,
      "",
      `Kod ${CODE_MAIL_MINUTES} dakika geçerlidir ve bir kez kullanılır.`,
      "Bu kodu siz istemediyseniz bu e-postayı silebilirsiniz.",
      "",
    ].join("\n"),
  };
}
