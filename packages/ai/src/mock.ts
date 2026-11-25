import { PROMPT_VERSION } from "./anthropic";
import type { Category } from "./categories";
import type { Classification } from "./schema";
import type { AiProvider, ClassifyResult, DigestInput, DigestResult, EmailInput } from "./types";

/**
 * Sadece geliştirme ve test için: anahtar kelimeyle "sınıflandırır", ağ
 * kullanmaz, maliyeti 0'dır. AI_PROVIDER=mock ile açılır. Staging/production'da
 * kullanılmaz.
 */
const RULES: [RegExp, Category, "low" | "normal" | "urgent"][] = [
  [/(şikayet|şikâyet|rezalet|berbat|kusurlu|yırtık|memnun değil)/i, "complaint", "urgent"],
  [/(iade|değişim|degisim)/i, "return_exchange", "normal"],
  [/(teklif|fiyat|toptan|adet|numune|katalog)/i, "quote_request", "normal"],
  [/(kargo|sevkiyat|teslimat|takip no)/i, "shipping", "normal"],
  [/(sipariş|siparis|order)/i, "order_question", "normal"],
  [/(fatura|ödeme|odeme|cari|ekstre)/i, "accounting", "low"],
  [/(kumaş|tedarik|numune gönder|üretim kapasitesi)/i, "supplier", "low"],
];

export class MockProvider implements AiProvider {
  readonly name = "mock";

  async classifyEmail(input: EmailInput): Promise<ClassifyResult> {
    const text = `${input.subject ?? ""}\n${input.body}`;
    const hit = RULES.find(([re]) => re.test(text));
    const category: Category = hit?.[1] ?? "other";
    const qty = text.match(/(\d{2,6})\s*(adet|ad\.|pcs)/i);
    const product = text.match(/(tişört|tshirt|t-shirt|sweatshirt|hoodie|pantolon|gömlek|elbise|polo|eşofman)/i);
    const order = text.match(/#?\b(\d{6,12})\b/);
    const data: Classification = {
      category,
      priority: hit?.[2] ?? "normal",
      summary: `${input.fromName || input.from}: ${(input.subject ?? "konu yok").slice(0, 120)}`,
      customer_name: input.fromName ?? null,
      company_name: null,
      order_refs: order && category !== "quote_request" ? [order[1]!] : [],
      products: product ? [{ name: product[1]!, quantity: qty ? Number(qty[1]) : null, size: null, color: null }] : [],
      requested_action: category === "quote_request" ? "Fiyat teklifi istiyor" : null,
      needs_reply: category !== "other",
      suggested_task: category === "quote_request" ? `${input.fromName || input.from} için teklif hazırla` : category === "complaint" ? "Müşteriyi ara, şikâyeti çöz" : null,
      confidence: hit ? 0.9 : 0.5,
    };
    return { ok: true, data, usage: { model: "mock", inputTokens: 0, outputTokens: 0, costUsd: 0 }, promptVersion: `${PROMPT_VERSION}-mock` };
  }

  async summarizeDay(input: DigestInput): Promise<DigestResult> {
    const s = input.stats;
    const lines = [
      `- Son 24 saatte ${s.total ?? 0} mail geldi; ${s.urgent ?? 0} acil, ${s.unanswered ?? 0} yanıtsız (eşik aşılmış).`,
      ...input.items.filter((i) => i.priority === "urgent").slice(0, 3).map((i) => `- Acil: ${i.from} — ${i.summary ?? i.subject}`),
      ...(input.overdueTasks.length ? [`- ${input.overdueTasks.length} geciken görev var.`] : []),
      ...(input.followUps.length ? [`- ${input.followUps.length} teklif takip bekliyor.`] : []),
    ];
    return { ok: true, text: lines.join("\n"), usage: { model: "mock", inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  }
}
