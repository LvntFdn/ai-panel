import type { Category } from "./categories";

/**
 * LLM'siz ön filtre. Hedef: mailin %30–50'si modele gitmesin.
 * Sadece kesin durumlarda karar verir; emin değilse null döner ve mail LLM'e gider.
 */

export type PrefilterInput = {
  from: string;
  fromName?: string | null;
  subject: string | null;
  headers: Record<string, string>;
};

export type PrefilterResult = {
  category: Extract<Category, "marketplace" | "automated">;
  priority: "low";
  summary: string;
  reason: string;
};

/** Pazaryeri ve e-ticaret altyapısı alan adları (alt alan adları dahil). */
export const MARKETPLACE_DOMAINS = [
  "trendyol.com",
  "hepsiburada.com",
  "amazon.com.tr",
  "amazon.com",
  "amazon.de",
  "n11.com",
  "ciceksepeti.com",
  "pazarama.com",
  "idefix.com",
  "shopify.com",
  "myshopify.com",
  "entegra.com",
  "entegrabilisim.com",
  "iyzico.com",
  "paytr.com",
  "yurticikargo.com",
  "araskargo.com.tr",
  "mngkargo.com.tr",
  "suratkargo.com.tr",
  "ptt.gov.tr",
  "hepsijet.com",
  "trendyolexpress.com",
];

/** Bilinen bülten / reklam / sosyal ağ gönderici alan adları. */
const BULK_DOMAINS = [
  "facebookmail.com",
  "linkedin.com",
  "instagram.com",
  "mailchimp.com",
  "mcsv.net",
  "sendgrid.net",
  "mailgun.org",
  "amazonses.com",
  "googlemail.com",
  "accounts.google.com",
  "youtube.com",
];

const NOREPLY = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|notifications?|bildirim|bilgilendirme|newsletter|bulten|info-noreply)([+._-].*)?@/i;
const SPAM_SUBJECT = /(kazandınız|tebrikler.*(ödül|hediye)|bitcoin|kripto.*(fırsat|kazanç)|viagra|casino|bahis|lottery|you have won|unclaimed|verify your account now)/i;
const BOUNCE_SUBJECT = /^(undeliver|delivery status notification|mail delivery failed|returned mail|iletilemedi|teslim edilemedi)/i;

function domainOf(addr: string): string {
  return addr.toLowerCase().split("@")[1] ?? "";
}

function matchesDomain(domain: string, list: string[]): boolean {
  return list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

export function prefilter(input: PrefilterInput): PrefilterResult | null {
  const from = input.from.toLowerCase();
  const domain = domainOf(from);
  const h = input.headers;
  const subject = input.subject ?? "";

  const automatedHeader =
    !!h["list-unsubscribe"] ||
    !!h["list-id"] ||
    (!!h["auto-submitted"] && !/^no\b/i.test(h["auto-submitted"])) ||
    /^(bulk|list|junk)$/i.test(h["precedence"] ?? "");
  const noreply = NOREPLY.test(from);

  if (matchesDomain(domain, MARKETPLACE_DOMAINS)) {
    // Pazaryerinden gelen maillerin neredeyse tamamı bildirimdir. Müşteri sorusu
    // ileten ve noreply olmayan mailler (ör. "müşteri sorusu") LLM'e bırakılır.
    if (noreply || !/(soru|şikayet|şikâyet|iade talebi|müşteri mesajı|question)/i.test(subject)) {
      return { category: "marketplace", priority: "low", summary: `Pazaryeri bildirimi (${domain}).`, reason: "marketplace_domain" };
    }
  }

  if (BOUNCE_SUBJECT.test(subject) || /^(mailer-daemon|postmaster)@/i.test(from)) {
    return { category: "automated", priority: "low", summary: "Teslim edilemeyen mail bildirimi.", reason: "bounce" };
  }
  if (/^(auto_reply|auto-replied)/i.test(h["auto-submitted"] ?? "") || /^(otomatik yanıt|automatic reply|auto(matic)?[- ]?reply|out of office|ofis dışında)/i.test(subject)) {
    return { category: "automated", priority: "low", summary: "Otomatik yanıt (ofis dışı vb.).", reason: "auto_reply" };
  }
  if (SPAM_SUBJECT.test(subject)) {
    return { category: "automated", priority: "low", summary: "Muhtemel spam.", reason: "spam_subject" };
  }
  if (matchesDomain(domain, BULK_DOMAINS)) {
    return { category: "automated", priority: "low", summary: `Toplu gönderim / bildirim (${domain}).`, reason: "bulk_domain" };
  }
  if (automatedHeader && noreply) {
    return { category: "automated", priority: "low", summary: "Otomatik bildirim / bülten.", reason: "noreply_list" };
  }
  if (h["list-unsubscribe"] && /(kampanya|indirim|fırsat|bülten|newsletter|% ?\d+|sale|webinar)/i.test(subject)) {
    return { category: "automated", priority: "low", summary: "Bülten / kampanya maili.", reason: "newsletter" };
  }
  return null;
}

/** Firma/kişi eşleştirmesinde alan adı firma sayılmayan genel sağlayıcılar. */
export const GENERIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.tr",
  "outlook.com",
  "outlook.com.tr",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.tr",
  "icloud.com",
  "me.com",
  "yandex.com",
  "yandex.com.tr",
  "yandex.ru",
  "mail.ru",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "gmx.com",
  "gmx.de",
  "windowslive.com",
  "superonline.com",
  "ttmail.com",
  "mynet.com",
]);

export function isGenericDomain(domain: string): boolean {
  return GENERIC_EMAIL_DOMAINS.has(domain.toLowerCase());
}
