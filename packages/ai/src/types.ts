import type { Classification } from "./schema";

/** Sınıflandırmaya giden mail. İçerik güvenilmeyen veridir. */
export type EmailInput = {
  from: string;
  fromName?: string | null;
  to: string[];
  subject: string | null;
  date: string;
  body: string;
  /** Uzun zincirlerde önceki mesajların kısa özeti. */
  threadSummary?: string | null;
  /** Mailin geldiği firmanın adı (bağlam için). */
  tenantName?: string | null;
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

export type DigestItem = {
  category: string;
  priority: string;
  from: string;
  subject: string | null;
  summary: string | null;
  awaitingReply: boolean;
};

export type DigestInput = {
  tenantName: string;
  day: string;
  stats: Record<string, number>;
  items: DigestItem[];
  overdueTasks: string[];
  followUps: string[];
};

export type DigestResult = { ok: true; text: string; usage: Usage } | { ok: false; reason: string; usage: Usage };

/**
 * Sağlayıcıdan bağımsız arayüz. Worker sadece buna bağımlıdır; sağlayıcı
 * değiştirmek yeni bir implementasyon yazmak demektir.
 */
export interface AiProvider {
  readonly name: string;
  classifyEmail(input: EmailInput): Promise<ClassifyResult>;
  summarizeDay(input: DigestInput): Promise<DigestResult>;
}
