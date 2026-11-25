import { CUSTOMER_CATEGORIES, QUIET_CATEGORIES, type Category } from "./categories";
import type { Classification, Product } from "./schema";

/** Gönderenin mevcut kayıtlarla eşleşmesi (worker doldurur). */
export type SenderMatch = {
  contactId: string | null;
  companyId: string | null;
  openOpportunityId: string | null;
  /** Genel sağlayıcı değilse alan adı. */
  domain: string | null;
};

/** "ayse.yilmaz@moda-tekstil.com.tr" → "Moda Tekstil" (yeni firma önerisi için tahmin). */
export function guessCompanyName(domain: string): string {
  const base = domain.replace(/\.(com|net|org|biz|info|co|gen|web|bel|k12|edu|gov)(\.[a-z]{2})?$/i, "").replace(/\.[a-z]{2}$/i, "");
  const label = base.split(".").pop() ?? base;
  return label
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase("tr") + w.slice(1))
    .join(" ");
}

/**
 * Onay kuyruğuna düşen öneri. Web'deki onay ekranı bu yapıyı okur; onaylanınca
 * işaretli kayıtlar oluşturulur. Alanlar düzeltilebilir (correction).
 */
export type ReviewProposal = {
  version: 1;
  reasons: ("low_confidence" | "classification_failed" | "new_customer" | "opportunity" | "task")[];
  classification: { category: string; priority: string; summary: string | null; confidence: number | null };
  sender: { email: string; name: string | null };
  company: { existingId: string | null; name: string | null; domain: string | null } | null;
  contact: { existingId: string | null; name: string | null; email: string } | null;
  opportunity: { existingId: string | null; title: string; products: Product[] } | null;
  task: { title: string; dueInDays: number } | null;
};

export type ProposalInput = {
  classification: Classification | null;
  failedReason?: string;
  match: SenderMatch;
  from: { address: string; name: string | null };
  subject: string | null;
  confidenceThreshold: number;
};

/** Hangi durumda insan onayı istenir? Gerekmiyorsa null. */
export function buildProposal(p: ProposalInput): { kind: string; proposal: ReviewProposal } | null {
  const c = p.classification;
  const reasons: ReviewProposal["reasons"] = [];

  if (!c) {
    reasons.push("classification_failed");
  } else if (c.confidence < p.confidenceThreshold && !QUIET_CATEGORIES.includes(c.category as Category)) {
    reasons.push("low_confidence");
  }

  const customerish = !!c && CUSTOMER_CATEGORIES.includes(c.category as Category);
  const isNewCustomer = customerish && !p.match.contactId;
  if (isNewCustomer) reasons.push("new_customer");

  const wantsOpportunity = c?.category === "quote_request";
  if (wantsOpportunity) reasons.push("opportunity");

  const taskTitle = c?.suggested_task && !QUIET_CATEGORIES.includes(c.category as Category) ? c.suggested_task : null;
  if (taskTitle) reasons.push("task");

  if (reasons.length === 0) return null;

  const senderName = c?.customer_name ?? p.from.name ?? null;
  const company =
    customerish && (p.match.companyId || p.match.domain || c?.company_name)
      ? {
          existingId: p.match.companyId,
          name: c?.company_name ?? (p.match.domain ? guessCompanyName(p.match.domain) : null),
          domain: p.match.domain,
        }
      : null;
  const contact = customerish ? { existingId: p.match.contactId, name: senderName, email: p.from.address } : null;

  const productText = c?.products.length
    ? c.products
        .slice(0, 3)
        .map((x) => `${x.quantity ? `${x.quantity} adet ` : ""}${x.name}`)
        .join(", ")
    : null;
  const who = company?.name || senderName || p.from.address;
  const opportunity = wantsOpportunity
    ? {
        existingId: p.match.openOpportunityId,
        title: productText ? `${who} — ${productText}` : `${who} — ${p.subject?.slice(0, 80) || "teklif isteği"}`,
        products: c!.products,
      }
    : null;

  const urgent = c?.priority === "urgent";
  const task = taskTitle ? { title: taskTitle, dueInDays: urgent ? 0 : 1 } : null;

  const kind = reasons.includes("classification_failed")
    ? "classification_failed"
    : opportunity
      ? "opportunity"
      : isNewCustomer
        ? "new_customer"
        : task
          ? "task"
          : "low_confidence";

  return {
    kind,
    proposal: {
      version: 1,
      reasons,
      classification: c
        ? { category: c.category, priority: c.priority, summary: c.summary, confidence: c.confidence }
        : { category: "other", priority: "normal", summary: null, confidence: null },
      sender: { email: p.from.address, name: senderName },
      company,
      contact,
      opportunity,
      task,
    },
  };
}
