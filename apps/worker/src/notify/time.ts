export const TZ = "Europe/Istanbul";

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});
const WD: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** İstanbul saatine göre tarih ("YYYY-MM-DD"), saat, dakika ve haftanın günü (1=Pzt). */
export function localNow(now = new Date()) {
  const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: WD[p.weekday!] ?? 1 };
}

/** "09:00" → 540 */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function inWorkHours(wh: { start: string; end: string; days: number[] }, now = new Date()): boolean {
  const l = localNow(now);
  const min = l.hour * 60 + l.minute;
  return wh.days.includes(l.weekday) && min >= toMinutes(wh.start) && min < toMinutes(wh.end);
}
