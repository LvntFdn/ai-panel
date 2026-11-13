/**
 * Konu satırından yanıt/iletme öneklerini temizler (Türkçe Outlook dahil):
 * "YNT: İLT: Re: [EXT] Fiyat teklifi" → "fiyat teklifi"
 */
const PREFIX = /^\s*((re|fw|fwd|ynt|yn|ilt|\u0130lt|ılt|ileti|\u0130leti|cvp|cevap|aw|wg|sv|vs|tr|rv|enc|odp|res)\s*(\[\d+\]|\(\d+\))?\s*[:：]|\[[^\]]{1,30}\])\s*/iu;

export function normalizeSubject(subject: string | null | undefined): string {
  let s = (subject ?? "").normalize("NFC");
  for (let i = 0; i < 10; i++) {
    const next = s.replace(PREFIX, "");
    if (next === s) break;
    s = next;
  }
  return s.replace(/\s+/g, " ").trim().toLocaleLowerCase("tr");
}

/**
 * Konuya göre zincirleme için fazla genel konular. Bunlarda yalnızca
 * Message-ID/References ile bağlanır; aksi halde ilgisiz mailler birleşir.
 */
const GENERIC = new Set(["", "bilgi", "merhaba", "teklif", "sipariş", "siparis", "fiyat", "soru", "hk", "test", "no subject", "(no subject)", "konu yok", "(konu yok)"]);

export function isGenericSubject(normalized: string): boolean {
  return normalized.length < 4 || GENERIC.has(normalized);
}

/** Zincir katılımcıları: kutunun kendi adresi hariç, küçük harf, tekil. */
export function participantsOf(addresses: string[], ownEmail: string): string[] {
  const own = ownEmail.toLowerCase();
  return [...new Set(addresses.map((a) => a.toLowerCase()).filter((a) => a && a !== own))];
}
