export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export function str(fd: FormData, k: string): string {
  return String(fd.get(k) ?? "").trim();
}

export function optStr(fd: FormData, k: string, max = 500): string | null {
  const v = str(fd, k);
  return v ? v.slice(0, max) : null;
}

/**
 * Türkçe tutar: "12.500,50" → "12500.50", "120.000" → "120000.00",
 * "12500,5" → "12500.50", "12500.5" → "12500.50". Geçersizse null.
 */
export function parseAmount(v: string): string | null {
  const t = v.replace(/\s|₺|TL|TRY/gi, "");
  if (!t) return null;
  let norm: string;
  if (t.includes(",")) norm = t.replace(/\./g, "").replace(",", ".");
  // Sadece nokta: son grubun 3 hanesi varsa binlik ayracıdır ("120.000", "1.250.000")
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) norm = t.replace(/\./g, "");
  else norm = t;
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null;
}
