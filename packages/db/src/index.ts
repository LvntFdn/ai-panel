import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { schema };
export { sql, and, or, eq, ne, desc, asc, inArray, isNull, count } from "drizzle-orm";

export type Db = ReturnType<typeof createDb>;

export function createDb(url = process.env.DATABASE_URL, opts: { max?: number } = {}) {
  if (!url) throw new Error("DATABASE_URL tanımlı değil");
  const client = postgres(url, { max: opts.max ?? 10 });
  return drizzle({ client, schema, casing: "snake_case" });
}
