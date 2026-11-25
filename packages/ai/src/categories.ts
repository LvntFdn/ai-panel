/**
 * Mail sınıfları. SDK'ya bağımlı değildir; panel de bu dosyayı kullanır
 * (`@ai-panel/ai/categories`). Liste firmayla teyit edilecek (Faz 3).
 */
export const CATEGORIES = [
  "quote_request", // teklif isteği
  "order_question", // sipariş sorusu
  "shipping", // kargo/sevkiyat
  "return_exchange", // iade/değişim
  "complaint", // şikâyet
  "supplier", // tedarikçi
  "accounting", // muhasebe/fatura
  "marketplace", // pazaryeri bildirimi
  "internal", // iç yazışma
  "other",
  "automated", // otomatik/spam
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  quote_request: "Teklif isteği",
  order_question: "Sipariş sorusu",
  shipping: "Kargo / sevkiyat",
  return_exchange: "İade / değişim",
  complaint: "Şikâyet",
  supplier: "Tedarikçi",
  accounting: "Muhasebe / fatura",
  marketplace: "Pazaryeri bildirimi",
  internal: "İç yazışma",
  other: "Diğer",
  automated: "Otomatik / spam",
};

/** Etiket rengi (panel Badge tonları). */
export const CATEGORY_TONES: Record<Category, "neutral" | "success" | "warning" | "danger" | "info"> = {
  quote_request: "success",
  order_question: "info",
  shipping: "info",
  return_exchange: "warning",
  complaint: "danger",
  supplier: "neutral",
  accounting: "neutral",
  marketplace: "neutral",
  internal: "neutral",
  other: "neutral",
  automated: "neutral",
};

/** Müşteriden gelen ve kayıt (müşteri/görev) önerisi üretebilecek sınıflar. */
export const CUSTOMER_CATEGORIES: readonly Category[] = [
  "quote_request",
  "order_question",
  "shipping",
  "return_exchange",
  "complaint",
];

/** Kaçırılması en pahalı sınıflar (başarı ölçütü: kaçırma < %5). */
export const CRITICAL_CATEGORIES: readonly Category[] = ["quote_request", "complaint"];

/** Kayıt önerisi üretmeyen, yanıt beklemeyen sınıflar. */
export const QUIET_CATEGORIES: readonly Category[] = ["marketplace", "automated", "internal"];

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}

export function categoryLabel(c: string | null | undefined, overrides?: Record<string, string>): string {
  if (!c) return "—";
  return overrides?.[c] || (isCategory(c) ? CATEGORY_LABELS[c] : c);
}

export const PRIORITY_LABELS = { low: "Düşük", normal: "Normal", urgent: "Acil" } as const;
