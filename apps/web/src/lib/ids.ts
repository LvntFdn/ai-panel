export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export function str(fd: FormData, k: string): string {
  return String(fd.get(k) ?? "").trim();
}

export function optStr(fd: FormData, k: string, max = 500): string | null {
  const v = str(fd, k);
  return v ? v.slice(0, max) : null;
}

/** "12.500,50" ya da "12500.5" → "12500.50"; geçersizse null. */
export function parseAmount(v: string): string | null {
  const t = v.replace(/\s|₺|TL/gi, "");
  if (!t) return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null;
}
