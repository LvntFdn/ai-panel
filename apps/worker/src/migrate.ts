import { runMigrations } from "@ai-panel/db/migrate";

const folder = process.env.MIGRATIONS_DIR ?? new URL("../../../packages/db/migrations", import.meta.url).pathname;

runMigrations(folder)
  .then(() => {
    console.log("[migrate] tamam");
    process.exit(0);
  })
  .catch((err) => {
    console.error("[migrate] başarısız:", err);
    process.exit(1);
  });
