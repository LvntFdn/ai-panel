/**
 * Yerel GreenMail'e test mailleri ekler (INBOX + Sent). Sadece geliştirme.
 *   pnpm tsx scripts/dev-imap-seed.ts [senaryo]
 */
import { ImapFlow } from "imapflow";

const client = new ImapFlow({
  host: "127.0.0.1", port: 13143, secure: false,
  auth: { user: "test@test.local", pass: "test1234" }, logger: false,
});

const days = (n: number) => new Date(Date.now() - n * 86_400_000);
const rfc = (d: Date) => d.toUTCString().replace("GMT", "+0000");

function mail(o: { id: string; from: string; to: string; subject: string; date: Date; body: string; inReplyTo?: string; refs?: string; html?: boolean; extra?: string; noId?: boolean }) {
  const h = [
    `From: ${o.from}`, `To: ${o.to}`, `Subject: ${o.subject}`, `Date: ${rfc(o.date)}`,
    o.noId ? "" : `Message-ID: <${o.id}@test.local>`,
    o.inReplyTo ? `In-Reply-To: <${o.inReplyTo}@test.local>` : "",
    o.refs ? `References: ${o.refs.split(" ").map((r) => `<${r}@test.local>`).join(" ")}` : "",
    o.extra ?? "",
    "MIME-Version: 1.0",
    `Content-Type: ${o.html ? "text/html" : "text/plain"}; charset=utf-8`,
    "Content-Transfer-Encoding: 8bit",
  ].filter(Boolean);
  return Buffer.from(h.join("\r\n") + "\r\n\r\n" + o.body + "\r\n");
}

const scenario = process.argv[2] ?? "initial";
await client.connect();
const list = await client.list();
if (!list.some((f) => f.path === "Sent")) await client.mailboxCreate("Sent");

if (scenario === "initial") {
  // 1) Teklif zinciri: müşteri → biz (Sent) → müşteri
  await client.append("INBOX", mail({ id: "q1", from: "Ayşe Yılmaz <ayse@musteri.com>", to: "test@test.local", subject: "Fiyat teklifi - 500 adet tişört", date: days(5), body: "Merhaba, 500 adet beyaz tişört (M/L) için fiyat alabilir miyiz?" }), [], days(5));
  await client.append("Sent", mail({ id: "q2", from: "test@test.local", to: "ayse@musteri.com", subject: "YNT: Fiyat teklifi - 500 adet tişört", date: days(4), body: "Merhaba Ayşe Hanım, teklifimiz ektedir.", inReplyTo: "q1", refs: "q1" }), ["\\Seen"], days(4));
  await client.append("INBOX", mail({ id: "q3", from: "Ayşe Yılmaz <ayse@musteri.com>", to: "test@test.local", subject: "Re: YNT: Fiyat teklifi - 500 adet tişört", date: days(3), body: "Teşekkürler, renk seçeneklerini de iletir misiniz?", inReplyTo: "q2", refs: "q1 q2" }), [], days(3));
  // 2) Başlıksız (Message-ID/References yok) ama aynı konu + aynı kişi → aynı zincire
  await client.append("INBOX", mail({ id: "s1", from: "kargo@firma.com", to: "test@test.local", subject: "Sipariş 12345 kargo durumu", date: days(2), body: "Siparişim nerede?", noId: true }), [], days(2));
  await client.append("INBOX", mail({ id: "s2", from: "kargo@firma.com", to: "test@test.local", subject: "RE: Sipariş 12345 kargo durumu", date: days(1), body: "Hâlâ bekliyorum.", noId: true }), [], days(1));
  // 3) HTML-only bülten + List-Unsubscribe
  await client.append("INBOX", mail({ id: "n1", from: "kampanya@pazaryeri.com", to: "test@test.local", subject: "Haftalık kampanyalar", date: days(1), html: true, body: "<html><body><h1>Kampanya</h1><p>Bu hafta <b>%20</b> indirim!</p><img src='x.png'></body></html>", extra: "List-Unsubscribe: <mailto:unsub@pazaryeri.com>" }), [], days(1));
  // 4) 40 gün önceki mail → ilk yüklemede ALINMAMALI
  await client.append("INBOX", mail({ id: "old1", from: "eski@musteri.com", to: "test@test.local", subject: "Eski konu", date: days(40), body: "Eski mail" }), [], days(40));
}
if (scenario === "new") {
  // Sonradan gelen mail + zincire yanıt
  await client.append("INBOX", mail({ id: "q4", from: "Ayşe Yılmaz <ayse@musteri.com>", to: "test@test.local", subject: "Re: Fiyat teklifi - 500 adet tişört", date: new Date(), body: "Siparişi onaylıyoruz.", inReplyTo: "q3", refs: "q1 q2 q3" }), [], new Date());
  await client.append("INBOX", mail({ id: "x1", from: "Mehmet <mehmet@yeni.com>", to: "test@test.local", subject: "İade talebi", date: new Date(), body: "Ürünü iade etmek istiyorum." }), [], new Date());
}
if (scenario === "dup") {
  // Aynı Message-ID ikinci kez (ör. hem INBOX'ta hem başka klasörde) → çift kayıt olmamalı
  await client.append("INBOX", mail({ id: "x1", from: "Mehmet <mehmet@yeni.com>", to: "test@test.local", subject: "İade talebi", date: new Date(), body: "Ürünü iade etmek istiyorum." }), [], new Date());
}
if (scenario === "live") {
  // Benzersiz yeni mail (otomatik senkron süresini ölçmek için)
  const id = `live-${Date.now()}`;
  await client.append("INBOX", mail({ id, from: "Zeynep <zeynep@musteri.com>", to: "test@test.local", subject: `Canlı test ${new Date().toLocaleTimeString("tr-TR")}`, date: new Date(), body: "Bu mail otomatik senkron süresini ölçmek için." }), [], new Date());
}
const s = await client.status("INBOX", { messages: true, uidNext: true });
const t = await client.status("Sent", { messages: true });
console.log(`seed "${scenario}" tamam. INBOX=${s && s.messages} Sent=${t && t.messages}`);
await client.logout();
