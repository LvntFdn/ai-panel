export const STAGES = ["new", "preparing_quote", "quote_sent", "negotiation", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  new: "Yeni talep",
  preparing_quote: "Teklif hazırlanıyor",
  quote_sent: "Teklif gönderildi",
  negotiation: "Görüşme",
  won: "Kazanıldı",
  lost: "Kaybedildi",
};

export const OPEN_STAGES: readonly Stage[] = ["new", "preparing_quote", "quote_sent", "negotiation"];

export function isStage(v: unknown): v is Stage {
  return typeof v === "string" && (STAGES as readonly string[]).includes(v);
}
