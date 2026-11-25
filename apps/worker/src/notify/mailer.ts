import nodemailer from "nodemailer";

export type OutgoingMail = { to: string[]; subject: string; html: string; text: string };
export type Mailer = { from: string; send(mail: OutgoingMail): Promise<void>; verify(): Promise<void> };

/**
 * cPanel SMTP (ya da herhangi bir SMTP). Tanımlı değilse null: bildirimler
 * "atlandı" olarak kaydedilir, Bugün ekranı yine çalışır.
 *   SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, SMTP_FROM ("AI Panel <bildirim@firma.com>")
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(env.SMTP_PORT || 465);
  const user = env.SMTP_USER?.trim();
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465,
    auth: user ? { user, pass: env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const from = env.SMTP_FROM?.trim() || user || `bildirim@${host}`;
  return {
    from,
    async send(mail) {
      if (!mail.to.length) return;
      await transport.sendMail({
        from,
        to: from,
        bcc: mail.to, // alıcılar birbirini görmesin
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
      });
    },
    async verify() {
      await transport.verify();
    },
  };
}

export function esc(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function appUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.APP_URL || env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Basit, tablo tabanlı mail şablonu (mail istemcileri için). */
export function layout(title: string, bodyHtml: string, footer = "Bu mail AI Operasyon Paneli tarafından otomatik gönderildi. Bildirim tercihlerinizi panelden değiştirebilirsiniz."): string {
  return `<!doctype html><html lang="tr"><body style="margin:0;background:#f5f5f5;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border:1px solid #e5e5e5;border-radius:8px">
<tr><td style="padding:20px 24px;border-bottom:1px solid #eee;font-size:18px;font-weight:600">${esc(title)}</td></tr>
<tr><td style="padding:20px 24px;font-size:14px;line-height:1.55">${bodyHtml}</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #eee;font-size:12px;color:#777">${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function section(title: string, rows: { href?: string; text: string; sub?: string }[]): string {
  if (!rows.length) return "";
  const items = rows
    .map(
      (r) =>
        `<li style="margin:0 0 8px">${r.href ? `<a href="${esc(r.href)}" style="color:#0b57d0;text-decoration:none">${esc(r.text)}</a>` : esc(r.text)}${r.sub ? `<div style="color:#666;font-size:13px">${esc(r.sub)}</div>` : ""}</li>`,
    )
    .join("");
  return `<h3 style="font-size:15px;margin:20px 0 8px">${esc(title)}</h3><ul style="padding-left:18px;margin:0">${items}</ul>`;
}
