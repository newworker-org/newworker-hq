// The text of an invitation mail. It holds the company, who invited, the link and the 7 days,
// and nothing else. No content of a Brain ever goes in a mail.

export const INVITATION_DAYS = 7;

export function invitationMail(input: { company: string; inviter: string; link: string }): {
  subject: string;
  text: string;
} {
  const { company, inviter, link } = input;
  return {
    subject: `${company} sizi newworker'a davet etti`,
    text: [
      `${company} sizi newworker'a davet etti.`,
      `Davet eden: ${inviter}.`,
      "",
      "Girmek için bu bağlantıyı açın:",
      link,
      "",
      `Bağlantı ${INVITATION_DAYS} gün geçerlidir.`,
      "",
    ].join("\n"),
  };
}
