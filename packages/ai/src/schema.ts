import { z } from "zod";
import { CATEGORIES } from "./categories";

export { CATEGORIES, type Category } from "./categories";

export const ProductSchema = z.object({
  name: z.string(),
  quantity: z.number().nullable(),
  size: z.string().nullable(),
  color: z.string().nullable(),
});

export const ClassificationSchema = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(["low", "normal", "urgent"]),
  /** En fazla 2 cümle, Türkçe. */
  summary: z.string(),
  customer_name: z.string().nullable(),
  company_name: z.string().nullable(),
  order_refs: z.array(z.string()),
  products: z.array(ProductSchema),
  requested_action: z.string().nullable(),
  needs_reply: z.boolean(),
  suggested_task: z.string().nullable(),
  /** 0–1 arası öz değerlendirme. */
  confidence: z.number(),
});

export type Classification = z.infer<typeof ClassificationSchema>;
export type Product = z.infer<typeof ProductSchema>;

/**
 * Modelden gelen çıktıyı son kez denetler (şema dışı = reddedilir) ve
 * sınırları uygular: güven 0–1, özet ≤ 400 karakter, listeler kısa.
 */
export function sanitizeClassification(raw: unknown): Classification | null {
  const r = ClassificationSchema.safeParse(raw);
  if (!r.success) return null;
  const c = r.data;
  const clip = (s: string | null, n: number) => (s == null ? null : s.trim().slice(0, n) || null);
  return {
    ...c,
    summary: c.summary.trim().slice(0, 400),
    customer_name: clip(c.customer_name, 120),
    company_name: clip(c.company_name, 160),
    order_refs: c.order_refs.map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, 20),
    products: c.products.slice(0, 30).map((p) => ({
      name: p.name.trim().slice(0, 160),
      quantity: p.quantity != null && Number.isFinite(p.quantity) && p.quantity >= 0 ? Math.round(p.quantity) : null,
      size: clip(p.size, 40),
      color: clip(p.color, 40),
    })),
    requested_action: clip(c.requested_action, 300),
    suggested_task: clip(c.suggested_task, 200),
    confidence: Math.min(1, Math.max(0, Number.isFinite(c.confidence) ? c.confidence : 0)),
  };
}
