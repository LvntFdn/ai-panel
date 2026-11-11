import { z } from "zod";

/** Başlangıç sınıfları; firmayla Faz 3'te teyit edilecek. */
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

export const ClassificationSchema = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(["low", "normal", "urgent"]),
  /** En fazla 2 cümle, Türkçe. */
  summary: z.string(),
  customer_name: z.string().nullable(),
  company_name: z.string().nullable(),
  order_refs: z.array(z.string()),
  products: z.array(
    z.object({
      name: z.string(),
      quantity: z.number().nullable(),
      size: z.string().nullable(),
      color: z.string().nullable(),
    }),
  ),
  requested_action: z.string().nullable(),
  needs_reply: z.boolean(),
  suggested_task: z.string().nullable(),
  /** 0–1 arası öz değerlendirme. */
  confidence: z.number(),
});

export type Classification = z.infer<typeof ClassificationSchema>;
