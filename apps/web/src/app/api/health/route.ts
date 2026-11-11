import { sql } from "@ai-panel/db";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Coolify / Uptime Kuma sağlık kontrolü. */
export async function GET() {
  try {
    await db().execute(sql`select 1`);
    return Response.json({ ok: true, db: "up" });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}
