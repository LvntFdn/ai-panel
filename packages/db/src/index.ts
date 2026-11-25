import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { schema };
export { sql, and, or, not, eq, ne, gt, gte, lt, lte, desc, asc, inArray, notInArray, isNull, isNotNull, ilike, count } from "drizzle-orm";

export type Db = ReturnType<typeof createDb>;

export function createDb(url = process.env.DATABASE_URL, opts: { max?: number } = {}) {
  if (!url) throw new Error("DATABASE_URL tanımlı değil");
  const client = postgres(url, { max: opts.max ?? 10 });
  return drizzle({ client, schema, casing: "snake_case" });
}
