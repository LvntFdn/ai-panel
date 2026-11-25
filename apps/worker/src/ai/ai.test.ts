import { describe, expect, it } from "vitest";
import { buildProposal, guessCompanyName, prefilter, sanitizeClassification, type Classification } from "@ai-panel/ai";
import { MockProvider } from "@ai-panel/ai";
import { resolveTenantSettings } from "@ai-panel/db";
import { inWorkHours, localNow } from "../notify/time";
import { esc } from "../notify/mailer";

const base: Classification = {
  category: "quote_request",
  priority: "normal",
  summary: "500 adet tişört için fiyat istiyor.",
  customer_name: "Ayşe Yılmaz",
  company_name: "Moda Tekstil",
  order_refs: [],
  products: [{ name: "tişört", quantity: 500, size: null, color: "siyah" }],
  requested_action: "Fiyat teklifi",
  needs_reply: true,
  suggested_task: "500 adet tişört için teklif hazırla",
  confidence: 0.92,
};
const noMatch = { contactId: null, companyId: null, openOpportunityId: null, domain: "moda-tekstil.com.tr" };

describe("ön filtre", () => {
  it("pazaryeri bildirimlerini ayıklar", () => {
    expect(prefilter({ from: "noreply@trendyol.com", subject: "Yeni siparişiniz var", headers: {} })?.category).toBe("marketplace");
    expect(prefilter({ from: "bildirim@mail.hepsiburada.com", subject: "Kampanya", headers: {} })?.category).toBe("marketplace");
  });
  it("pazaryeri üzerinden gelen müşteri sorusunu LLM'e bırakır", () => {
    expect(prefilter({ from: "satici-destek@trendyol.com", subject: "Müşteri sorusu: beden", headers: {} })).toBeNull();
  });
  it("bülten, otomatik yanıt ve geri dönen maili ayıklar", () => {
    expect(prefilter({ from: "news@marka.com", subject: "%50 indirim başladı", headers: { "list-unsubscribe": "<mailto:x>" } })?.category).toBe("automated");
    expect(prefilter({ from: "ali@firma.com", subject: "Otomatik yanıt: ofis dışındayım", headers: {} })?.reason).toBe("auto_reply");
    expect(prefilter({ from: "mailer-daemon@mx.firma.com", subject: "Undelivered Mail", headers: {} })?.reason).toBe("bounce");
  });
  it("normal müşteri mailine dokunmaz", () => {
    expect(prefilter({ from: "ayse@moda-tekstil.com.tr", subject: "Fiyat teklifi - 500 adet", headers: {} })).toBeNull();
    // Liste başlığı var ama noreply değil ve kampanya değil: emin değiliz → LLM
    expect(prefilter({ from: "ayse@musteri.com", subject: "Sipariş hk.", headers: { "list-id": "<x>" } })).toBeNull();
  });
});

describe("çıktı denetimi", () => {
  it("şemaya uymayan çıktıyı reddeder", () => {
    expect(sanitizeClassification({ category: "bilinmeyen" })).toBeNull();
    expect(sanitizeClassification(null)).toBeNull();
  });
  it("sınırları uygular", () => {
    const c = sanitizeClassification({ ...base, confidence: 7, products: [{ name: " x ", quantity: -3, size: "", color: null }] })!;
    expect(c.confidence).toBe(1);
    expect(c.products[0]).toEqual({ name: "x", quantity: null, size: null, color: null });
  });
});

describe("onay önerisi", () => {
  it("yeni müşteriden teklif isteği → firma + kişi + fırsat + görev", () => {
    const r = buildProposal({ classification: base, match: noMatch, from: { address: "ayse@moda-tekstil.com.tr", name: "Ayşe" }, subject: "Teklif", confidenceThreshold: 0.7 })!;
    expect(r.kind).toBe("opportunity");
    expect(r.proposal.reasons).toEqual(expect.arrayContaining(["new_customer", "opportunity", "task"]));
    expect(r.proposal.company?.name).toBe("Moda Tekstil");
    expect(r.proposal.opportunity?.title).toContain("500 adet tişört");
    expect(r.proposal.task?.dueInDays).toBe(1);
  });
  it("bilinen müşterinin açık fırsatı varsa yenisini değil var olanı önerir", () => {
    const r = buildProposal({ classification: base, match: { ...noMatch, contactId: "c1", companyId: "f1", openOpportunityId: "o1" }, from: { address: "a@b.com", name: null }, subject: null, confidenceThreshold: 0.7 })!;
    expect(r.proposal.opportunity?.existingId).toBe("o1");
    expect(r.proposal.reasons).not.toContain("new_customer");
  });
  it("bildirim sınıfında öneri üretmez", () => {
    const r = buildProposal({ classification: { ...base, category: "marketplace", suggested_task: null, confidence: 0.3 }, match: noMatch, from: { address: "x@y.com", name: null }, subject: null, confidenceThreshold: 0.7 });
    expect(r).toBeNull();
  });
  it("düşük güven ve başarısız sınıflandırma kuyruğa düşer", () => {
    const low = buildProposal({ classification: { ...base, category: "other", suggested_task: null, confidence: 0.4 }, match: noMatch, from: { address: "x@y.com", name: null }, subject: null, confidenceThreshold: 0.7 })!;
    expect(low.kind).toBe("low_confidence");
    const failed = buildProposal({ classification: null, match: noMatch, from: { address: "x@y.com", name: null }, subject: null, confidenceThreshold: 0.7 })!;
    expect(failed.kind).toBe("classification_failed");
  });
  it("alan adından firma adı tahmin eder", () => {
    expect(guessCompanyName("moda-tekstil.com.tr")).toBe("Moda Tekstil");
    expect(guessCompanyName("mail.abcgiyim.com")).toBe("Abcgiyim");
  });
});

describe("sahte sağlayıcı", () => {
  it("anahtar kelimeyle sınıflandırır", async () => {
    const r = await new MockProvider().classifyEmail({ from: "a@b.com", to: [], subject: "Ürün kusurlu geldi, şikayetçiyim", date: "", body: "" });
    expect(r.ok && r.data.category).toBe("complaint");
  });
});

describe("firma ayarları ve saat", () => {
  it("eksik ayarları varsayılanla tamamlar ve sınırlar", () => {
    const s = resolveTenantSettings({ replyThresholdHours: 0, digest: { hour: 30 } });
    expect(s.replyThresholdHours).toBe(1);
    expect(s.digest).toEqual({ enabled: true, hour: 23 });
    expect(s.followUpDays).toBe(3);
  });
  it("İstanbul saatini hesaplar", () => {
    const l = localNow(new Date("2026-11-23T05:30:00Z")); // Pazartesi 08:30 TR
    expect(l).toMatchObject({ day: "2026-11-23", hour: 8, minute: 30, weekday: 1 });
    expect(inWorkHours({ start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] }, new Date("2026-11-23T05:30:00Z"))).toBe(false);
    expect(inWorkHours({ start: "08:00", end: "18:00", days: [1] }, new Date("2026-11-23T05:30:00Z"))).toBe(true);
  });
  it("mail içeriğini HTML'de kaçışlar", () => {
    expect(esc('<script>"x"</script>')).toBe("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
  });
});
