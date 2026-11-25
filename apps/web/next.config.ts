import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));

const config: NextConfig = {
  // Docker imajı için kendi kendine yeten çıktı
  output: "standalone",
  // Monorepo kökünden izleme; workspace paketleri standalone'a dahil olsun
  outputFileTracingRoot: path.join(here, "../.."),
  transpilePackages: ["@ai-panel/db", "@ai-panel/mail", "@ai-panel/ai"],
  // Ağ/soket kullanan paketler Node olarak kalsın (paketlenmesin)
  serverExternalPackages: ["imapflow", "bullmq", "ioredis"],
  poweredByHeader: false,
};

export default config;
