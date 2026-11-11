import type { Classification } from "./schema";

/** Sınıflandırmaya giden mail. İçerik güvenilmeyen veridir. */
export type EmailInput = {
  from: string;
  to: string[];
  subject: string | null;
  date: string;
  body: string;
  /** Uzun zincirlerde önceki mesajların kısa özeti. */
  threadSummary?: string | null;
};

export type Usage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

export type ClassifyResult =
  | { ok: true; data: Classification; usage: Usage; promptVersion: string }
  | { ok: false; reason: "refusal" | "invalid_output" | "max_tokens"; usage: Usage; promptVersion: string };

/**
 * Sağlayıcıdan bağımsız arayüz. Worker sadece buna bağımlıdır; sağlayıcı
 * değiştirmek yeni bir implementasyon yazmak demektir.
 */
export interface AiProvider {
  classifyEmail(input: EmailInput): Promise<ClassifyResult>;
}
