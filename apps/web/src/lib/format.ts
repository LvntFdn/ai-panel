const rtf = new Intl.RelativeTimeFormat("tr", { numeric: "auto" });
const dtf = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const dayf = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });
const timef = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

export function relativeTime(d: Date | null | undefined, now = new Date()): string {
  if (!d) return "hiç";
  const s = Math.round((d.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}

export function dateTime(d: Date | null | undefined): string {
  return d ? dtf.format(d) : "—";
}

/** Gelen kutusu listesi: bugünse saat, değilse gün. */
export function shortDate(d: Date | null | undefined, now = new Date()): string {
  if (!d) return "";
  return dayf.format(d) === dayf.format(now) ? timef.format(d) : dayf.format(d);
}

const money = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function amount(v: string | number | null | undefined, currency = "TRY"): string {
  if (v == null || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const sym = currency === "TRY" ? "₺" : currency === "USD" ? "$" : currency === "EUR" ? "€" : `${currency} `;
  return `${sym}${money.format(n)}`;
}

export function usd(v: number): string {
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v > 0 && v < 1 ? 4 : 2 })}`;
}

/** Dakika → "45 dk" / "2 sa 15 dk" / "3,5 gün". */
export function duration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "—";
  const m = Math.round(minutes);
  if (m < 60) return `${m} dk`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} sa${m % 60 ? ` ${m % 60} dk` : ""}`;
  const d = m / 1440;
  return `${d.toFixed(d < 10 ? 1 : 0).replace(".", ",")} gün`;
}

const dateOnly = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });
export function dayDate(d: Date | null | undefined): string {
  return d ? dateOnly.format(d) : "—";
}

/** <input type="date"> için İstanbul tarihi. */
export function inputDate(d: Date | null | undefined): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);
}

/** "2026-11-30" → o günün 18:00'i (İstanbul). Görev son tarihi için. */
export function fromInputDate(v: string | null | undefined): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return new Date(`${v}T18:00:00+03:00`);
}

/** Bugünden n gün sonrası, 18:00 (İstanbul). */
export function daysFromNow(n: number): Date {
  return fromInputDate(inputDate(new Date(Date.now() + n * 86_400_000)))!;
}
