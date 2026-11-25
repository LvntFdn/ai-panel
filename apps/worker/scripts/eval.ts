/**
 * Etiketli değerlendirme seti üzerinde sınıflandırma doğruluğu.
 *
 *   pnpm tsx --env-file=../../.env scripts/eval.ts eval/sample.jsonl [--mock] [--limit 50]
 *
 * Her satır: {"id","from","subject","body","expected_category","expected_priority"?, "headers"?}
 * Gerçek firma maillerinden hazırlanan set (150–200 anonim mail) repoya GİRMEZ;
 * eval/ altında *.local.jsonl adıyla tutun (.gitignore).
 *
 * Başarı ölçütleri (CLAUDE.md): doğruluk ≥ %85; teklif ve şikâyette kaçırma < %5.
 * Not: Gerçek modelle çalıştırmak API ücreti doğurur (Haiku: ~0,0005 $/mail).
 */
import { readFileSync } from "node:fs";
import { CATEGORIES, CRITICAL_CATEGORIES, MockProvider, createProvider, prefilter, type AiProvider } from "@ai-panel/ai";

type Row = { id: string; from: string; subject: string; body: string; expected_category: string; expected_priority?: string; headers?: Record<string, string> };

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
if (!file) {
  console.error("Kullanım: scripts/eval.ts <dosya.jsonl> [--mock] [--limit N]");
  process.exit(1);
}
const limitIdx = args.indexOf("--limit");
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : Infinity;
const provider: AiProvider | null = args.includes("--mock") ? new MockProvider() : createProvider();
if (!provider) {
  console.error("ANTHROPIC_API_KEY yok. --mock ile sahte sağlayıcıyı deneyebilirsiniz.");
  process.exit(1);
}

const rows: Row[] = readFileSync(file, "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as Row)
  .slice(0, limit);

const confusion = new Map<string, Map<string, number>>();
let correct = 0;
let prefiltered = 0;
let cost = 0;
const misses: string[] = [];

for (const r of rows) {
  const pre = prefilter({ from: r.from, subject: r.subject, headers: r.headers ?? {} });
  let got: string;
  if (pre) {
    prefiltered++;
    got = pre.category;
  } else {
    const res = await provider.classifyEmail({ from: r.from, to: [], subject: r.subject, date: new Date().toISOString(), body: r.body });
    cost += res.usage.costUsd;
    got = res.ok ? res.data.category : `HATA:${res.reason}`;
  }
  if (got === r.expected_category) correct++;
  else misses.push(`  ${r.id}: beklenen=${r.expected_category} bulunan=${got} — ${r.subject}`);
  const row = confusion.get(r.expected_category) ?? new Map<string, number>();
  row.set(got, (row.get(got) ?? 0) + 1);
  confusion.set(r.expected_category, row);
  process.stdout.write(".");
}
console.log("\n");

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
console.log(`Sağlayıcı: ${provider.name} | ${rows.length} mail | ön filtre: ${prefiltered} (${pct(prefiltered, rows.length)})`);
console.log(`Doğruluk: ${pct(correct, rows.length)} (hedef ≥ %85) | maliyet: $${cost.toFixed(4)}\n`);
console.log("Sınıf            adet  recall  precision");
for (const c of CATEGORIES) {
  const row = confusion.get(c);
  const total = row ? [...row.values()].reduce((a, b) => a + b, 0) : 0;
  const tp = row?.get(c) ?? 0;
  let predicted = 0;
  for (const r of confusion.values()) predicted += r.get(c) ?? 0;
  if (!total && !predicted) continue;
  const flag = CRITICAL_CATEGORIES.includes(c) && total && 1 - tp / total >= 0.05 ? "  ⚠ kaçırma ≥ %5" : "";
  console.log(`${c.padEnd(16)} ${String(total).padStart(4)}  ${pct(tp, total).padStart(6)}  ${pct(tp, predicted).padStart(9)}${flag}`);
}
if (misses.length) console.log(`\nYanlışlar:\n${misses.join("\n")}`);
process.exit(0);
