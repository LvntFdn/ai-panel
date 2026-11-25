import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import type { AiProvider } from "./types";

/**
 * Ortama göre sağlayıcı: AI_PROVIDER=mock → sahte (geliştirme), ANTHROPIC_API_KEY
 * varsa Anthropic, yoksa null (AI kapalı; mailler "beklemede" kalır, anahtar
 * eklenince işlenir).
 */
export function createProvider(env: NodeJS.ProcessEnv = process.env): AiProvider | null {
  if (env.AI_PROVIDER === "mock") return new MockProvider();
  if (env.AI_PROVIDER === "off") return null;
  if (env.ANTHROPIC_API_KEY?.trim()) return new AnthropicProvider(env.ANTHROPIC_API_KEY.trim());
  return null;
}
