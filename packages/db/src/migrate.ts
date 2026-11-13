import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Bekleyen migration'ları uygular. Worker konteyneri başlarken çalışır
 * (tek örnek olduğu için yarış durumu yok). Drizzle, uygulananları
 * drizzle.__drizzle_migrations tablosunda tutar.
 */
export async function runMigrations(migrationsFolder: string, url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL tanımlı değil");
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle({ client }), { migrationsFolder });
  } finally {
    await client.end();
  }
}
