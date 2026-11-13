import { describe, expect, it } from "vitest";
import { encryptSecret, decryptSecret } from "@ai-panel/db/secret";
import { detectSentFolder, describeImapError } from "@ai-panel/mail";
import { normalizeSubject, isGenericSubject, participantsOf } from "./thread";
import { isAutomated, normalizeMessageId, syntheticMessageId, parseEmail } from "./parse";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("normalizeSubject", () => {
  it("Türkçe ve İngilizce önekleri temizler", () => {
    expect(normalizeSubject("YNT: İLT: Re: Fiyat Teklifi")).toBe("fiyat teklifi");
    expect(normalizeSubject("RE: [EXT] Fw: Sipariş 12345")).toBe("sipariş 12345");
    expect(normalizeSubject("Re[2]: konu")).toBe("konu");
    expect(normalizeSubject(null)).toBe("");
  });
  it("genel konuları tanır", () => {
    expect(isGenericSubject("bilgi")).toBe(true);
    expect(isGenericSubject("fiyat teklifi - 500 adet")).toBe(false);
  });
  it("katılımcılardan kutunun kendisini çıkarır", () => {
    expect(participantsOf(["A@x.com", "kutu@firma.com", "a@x.com"], "KUTU@firma.com")).toEqual(["a@x.com"]);
  });
});

describe("parse", () => {
  it("Message-ID'yi köşeli parantezle normalleştirir", () => {
    expect(normalizeMessageId(" abc@x ")).toBe("<abc@x>");
    expect(normalizeMessageId("<abc@x>")).toBe("<abc@x>");
    expect(normalizeMessageId("")).toBeNull();
  });
  it("sentetik kimlik kararlıdır", () => {
    const p = { from: "a@x", date: new Date("2026-01-01T00:00:00Z"), subject: "s", size: 10 };
    expect(syntheticMessageId(p)).toBe(syntheticMessageId({ ...p }));
    expect(syntheticMessageId(p)).not.toBe(syntheticMessageId({ ...p, size: 11 }));
  });
  it("otomatik mailleri tanır", () => {
    expect(isAutomated({ headers: { "list-unsubscribe": "<mailto:x>" }, from: { address: "a@b" } })).toBe(true);
    expect(isAutomated({ headers: {}, from: { address: "noreply@trendyol.com" } })).toBe(true);
    expect(isAutomated({ headers: { "auto-submitted": "no" }, from: { address: "ayse@musteri.com" } })).toBe(false);
  });
  it("ham maili ayrıştırır, HTML'i metne çevirir", async () => {
    const raw = Buffer.from(
      "From: Ayşe <AYSE@Musteri.com>\r\nTo: a@b.com, c@d.com\r\nSubject: =?UTF-8?B?xZ5pa2F5ZXQ=?=\r\nMessage-ID: <m1@x>\r\nReferences: <r1@x> <r2@x>\r\nDate: Mon, 02 Nov 2026 10:00:00 +0300\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Merhaba <b>dünya</b></p><img src=\"x.png\">",
    );
    const p = await parseEmail(raw, new Date());
    expect(p.from.address).toBe("ayse@musteri.com");
    expect(p.to.map((a) => a.address)).toEqual(["a@b.com", "c@d.com"]);
    expect(p.subject).toBe("Şikayet");
    expect(p.references).toEqual(["<r1@x>", "<r2@x>"]);
    expect(p.text).toContain("Merhaba");
    expect(p.text).not.toContain("x.png");
  });
});

describe("mail paketi", () => {
  it("Gönderilmişler klasörünü bulur", () => {
    expect(detectSentFolder([{ path: "INBOX", name: "INBOX", specialUse: null }, { path: "INBOX.Sent", name: "Sent", specialUse: null }])).toBe("INBOX.Sent");
    expect(detectSentFolder([{ path: "Giden", name: "Giden", specialUse: "\\Sent" }])).toBe("Giden");
    expect(detectSentFolder([{ path: "INBOX", name: "INBOX", specialUse: null }])).toBeNull();
  });
  it("şifre hatasını ayırt eder", () => {
    expect(describeImapError({ authenticationFailed: true }).kind).toBe("auth");
    expect(describeImapError({ code: "ENOTFOUND" }).kind).toBe("connection");
  });
});

describe("parola şifreleme", () => {
  it("şifreler ve çözer; her seferinde farklı çıktı", () => {
    const a = encryptSecret("gizli-Şifre", KEY);
    expect(a).not.toBe(encryptSecret("gizli-Şifre", KEY));
    expect(decryptSecret(a, KEY)).toBe("gizli-Şifre");
  });
  it("yanlış anahtarla çözülemez", () => {
    const a = encryptSecret("x", KEY);
    expect(() => decryptSecret(a, Buffer.alloc(32, 8).toString("base64"))).toThrow();
  });
});
