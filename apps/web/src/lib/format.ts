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
