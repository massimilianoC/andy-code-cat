/** `"Name" <address>`: the mailbox of SMTP_FROM (the authenticated one), the platform's name. */
export function senderWithName(from: string, name: string): string {
    const address = /<([^>]+)>/.exec(from)?.[1]?.trim() ?? from.trim();
    const display = name.replace(/["\\\r\n]/g, "").trim();
    return display ? `"${display}" <${address}>` : address;
}
