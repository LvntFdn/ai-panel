import "server-only";
import { createDb, type Db } from "@ai-panel/db";

// Geliştirmede hot-reload'da bağlantı havuzunun çoğalmasını önle
const g = globalThis as unknown as { __db?: Db };

export function db(): Db {
  g.__db ??= createDb();
  return g.__db;
}
