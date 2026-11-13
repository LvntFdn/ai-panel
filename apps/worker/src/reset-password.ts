/**
 * Parola sıfırlama: yeni rastgele parola üretir, SADECE BİR KEZ ekrana yazar
 * ve kullanıcının tüm açık oturumlarını kapatır.
 *
 *   node dist/reset-password.js --email ali@firma.com
 */
import { parseArgs } from "node:util";
import { hashPassword } from "better-auth/crypto";
import { accounts, and, auditLog, createDb, eq, sessions, users } from "@ai-panel/db";
import { generatePassword } from "./password";

function fail(msg: string): never {
  console.error(`Hata: ${msg}`);
  process.exit(1);
}

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  const email = values.email?.trim().toLowerCase();
  if (!email) fail("--email gerekli");

  const db = createDb(undefined, { max: 1 });
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (!user) fail(`${email} bulunamadı`);

  const password = generatePassword();
  const hash = await hashPassword(password);

  await db.transaction(async (tx) => {
    const updated = await tx
      .update(accounts)
      .set({ password: hash })
      .where(and(eq(accounts.userId, user.id), eq(accounts.providerId, "credential")))
      .returning({ id: accounts.id });
    if (updated.length === 0) throw new Error("Kullanıcının e-posta/şifre hesabı yok");
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.insert(auditLog).values({
      tenantId: user.tenantId,
      action: "user.reset_password_cli",
      entityType: "user",
      entityId: user.id,
    });
  });

  console.log(`\nParola sıfırlandı: ${email}`);
  console.log(`  Yeni parola : ${password}`);
  console.log("\nTüm açık oturumlar kapatıldı. Bu parola bir daha gösterilmeyecek.\n");
  process.exit(0);
}

main().catch((err) => fail((err as Error).message));
