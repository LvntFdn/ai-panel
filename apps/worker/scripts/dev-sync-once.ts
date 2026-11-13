/** Geliştirme: GreenMail kutusunu (yoksa) ekler, bir kez senkronlar ve sonucu yazar. */
import { createDb, eq, mailboxes, messages, tenants, threads, asc } from "@ai-panel/db";
import { encryptSecret } from "@ai-panel/db/secret";
import { syncMailbox } from "../src/sync/sync-mailbox";

const db = createDb(undefined, { max: 2 });
const tenant = await db.query.tenants.findFirst({ where: eq(tenants.slug, "pilot") });
if (!tenant) throw new Error("pilot firması yok");
let mb = await db.query.mailboxes.findFirst({ where: eq(mailboxes.email, "test@test.local") });
if (!mb) {
  [mb] = await db.insert(mailboxes).values({
    tenantId: tenant.id, email: "test@test.local", displayName: "Test kutusu",
    imapHost: "127.0.0.1", imapPort: 13143, imapSecure: false, username: "test@test.local",
    secretEnc: encryptSecret(process.argv[2] === "wrongpass" ? "yanlis" : "test1234"), sentFolder: "Sent",
  }).returning();
}
const stats = await syncMailbox(db, mb!.id, (m) => console.log("  log:", m));
console.log("istatistik:", JSON.stringify(stats));
const ts = await db.select().from(threads).where(eq(threads.mailboxId, mb!.id)).orderBy(asc(threads.firstMessageAt));
for (const t of ts) {
  const ms = await db.select({ s: messages.subject, d: messages.direction, f: messages.fromAddress, sn: messages.snippet }).from(messages).where(eq(messages.threadId, t.id)).orderBy(asc(messages.sentAt));
  console.log(`ZİNCİR "${t.subject}" | ${t.messageCount} mesaj | yanıt bekliyor=${t.awaitingReply} | son=${t.lastDirection} | katılımcı=${t.participants.join(",")}`);
  for (const m of ms) console.log(`   - [${m.d}] ${m.f}: ${m.s} :: ${m.sn?.slice(0, 60)}`);
}
const st = await db.query.mailboxes.findFirst({ where: eq(mailboxes.id, mb!.id) });
console.log("kutu:", st?.status, "| syncState:", JSON.stringify(st?.syncState), "| lastSyncedAt:", st?.lastSyncedAt?.toISOString());
process.exit(0);
