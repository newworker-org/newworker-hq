// The one way the service sends a mail. Plain text only. Later code (the invitation, task C2.2)
// reaches it as Platform.mail. No content of a Brain ever goes in a mail.
//
// Nothing in this folder may import a Node module: the Worker runs it.

export interface Mail {
  /**
   * Sends one plain-text mail. Throws when it was not sent: MailError when the provider refused or
   * could not be reached, MailHeld when no key is set. No error holds the key, an address or a text.
   */
  send(to: string, subject: string, text: string): Promise<void>;
}
