import { createHash } from "node:crypto";
import { simpleParser, type AddressObject } from "mailparser";
import { convert } from "html-to-text";
import type { Address, AttachmentMeta } from "@ai-panel/db";

/** Saklanan gövdenin üst sınırı (karakter). Uzun zincirler/bültenler için. */
export const MAX_TEXT_CHARS = 100_000;

/** Ön filtre (Faz 3) için saklanan başlıklar. */
const KEPT_HEADERS = [
  "list-unsubscribe",
  "list-id",
  "auto-submitted",
  "precedence",
  "x-auto-response-suppress",
  "return-path",
  "x-mailer",
];

export type ParsedEmail = {
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string | null;
  sentAt: Date;
  text: string;
  snippet: string;
  attachments: AttachmentMeta[];
  headers: Record<string, string>;
};

function addresses(obj: AddressObject | AddressObject[] | undefined): Address[] {
  if (!obj) return [];
  const list = Array.isArray(obj) ? obj : [obj];
  const out: Address[] = [];
  for (const o of list) {
    for (const v of o.value) {
      // Grup adreslerini düzleştir
      const items = v.group?.length ? v.group : [v];
      for (const a of items) {
        if (a.address) out.push({ address: a.address.toLowerCase(), ...(a.name ? { name: a.name } : {}) });
      }
    }
  }
  return out;
}

/** "<abc@x>" biçimini korur; boşlukları temizler. */
export function normalizeMessageId(id: string | undefined | null): string | null {
  if (!id) return null;
  const t = id.trim();
  if (!t) return null;
  return t.startsWith("<") ? t : `<${t}>`;
}

function splitIds(v: string | string[] | undefined): string[] {
  if (!v) return [];
  const raw = Array.isArray(v) ? v.join(" ") : v;
  return (raw.match(/<[^<>\s]+>/g) ?? []).map((x) => x.trim());
}

/** Message-ID yoksa içerikten kararlı bir kimlik üretir (aynı mail iki kez gelirse aynı kimlik). */
export function syntheticMessageId(parts: { from: string; date: Date; subject: string | null; size: number }): string {
  const h = createHash("sha256")
    .update(`${parts.from}|${parts.date.toISOString()}|${parts.subject ?? ""}|${parts.size}`)
    .digest("hex")
    .slice(0, 32);
  return `<synthetic-${h}@ai-panel.local>`;
}

function htmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "img", format: "skip" },
      { selector: "a", options: { ignoreHref: true } },
    ],
  });
}

/**
 * Otomatik/toplu gönderim mi? (bülten, bildirim, otomatik yanıt). Bunlar
 * "yanıt bekliyor" sayılmaz; Faz 3 ön filtresi de bunu kullanır.
 */
export function isAutomated(p: Pick<ParsedEmail, "headers" | "from">): boolean {
  const h = p.headers;
  if (h["list-unsubscribe"] || h["list-id"]) return true;
  if (h["auto-submitted"] && !/^no\b/i.test(h["auto-submitted"])) return true;
  if (/^(bulk|list|junk|auto_reply)$/i.test(h["precedence"] ?? "")) return true;
  if (h["x-auto-response-suppress"]) return true;
  return /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce|notifications?)([+._-].*)?@/i.test(p.from.address);
}

export function makeSnippet(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 200);
}

export async function parseEmail(source: Buffer, fallbackDate: Date): Promise<ParsedEmail> {
  const m = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });

  const from = addresses(m.from)[0] ?? { address: "bilinmeyen@bilinmeyen" };
  const sentAt = m.date && !Number.isNaN(m.date.getTime()) ? m.date : fallbackDate;
  const subject = m.subject?.trim() || null;

  let text = m.text?.trim() || (typeof m.html === "string" ? htmlToText(m.html).trim() : "");
  // mailparser HTML'den metin üretirken resim adlarını [x.png] olarak bırakır
  text = text.replace(/\[[^\]\n]{1,200}\.(png|jpe?g|gif|webp|svg|bmp)\]/gi, "").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS) + "\n[…kısaltıldı]";

  const headers: Record<string, string> = {};
  for (const name of KEPT_HEADERS) {
    const line = m.headerLines.find((h) => h.key === name);
    if (line) headers[name] = line.line.slice(name.length + 1).trim().slice(0, 1000);
  }

  return {
    messageId:
      normalizeMessageId(m.messageId) ??
      syntheticMessageId({ from: from.address, date: sentAt, subject, size: source.length }),
    inReplyTo: splitIds(m.inReplyTo)[0] ?? null,
    references: splitIds(m.references),
    from,
    to: addresses(m.to),
    cc: addresses(m.cc),
    subject,
    sentAt,
    text,
    snippet: makeSnippet(text),
    attachments: m.attachments
      .filter((a) => a.contentDisposition === "attachment" || !a.related)
      .map((a) => ({ filename: a.filename ?? null, contentType: a.contentType, size: a.size })),
    headers,
  };
}
