/**
 * Kullanıcı oluşturma komutu (kayıt kapalı olduğu için ilk kullanıcılar böyle eklenir).
 * Rastgele bir parola üretir ve SADECE BİR KEZ ekrana yazar.
 *
 *   node dist/create-user.js --email ali@firma.com --name "Ali Veli" --role super_admin
 *   node dist/create-user.js --email ayse@firma.com --name "Ayşe" --role tenant_admin \
 *        --tenant pilot --tenant-name "Pilot Firma A.Ş."
 */
import { randomBytes, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { hashPassword } from "better-auth/crypto";
import { accounts, auditLog, createDb, eq, tenants, userRole, users } from "@ai-panel/db";

type Role = (typeof userRole.enumValues)[number];

function fail(msg: string): never {
  console.error(`Hata: ${msg}`);
  process.exit(1);
}

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      name: { type: "string" },
      role: { type: "string", default: "viewer" },
      tenant: { type: "string" },
      "tenant-name": { type: "string" },
    },
  });

  const email = values.email?.trim().toLowerCase();
  const name = values.name?.trim();
  const role = values.role as Role;
  if (!email || !email.includes("@")) fail("--email gerekli");
  if (!name) fail("--name gerekli");
  if (!userRole.enumValues.includes(role)) fail(`--role şunlardan biri olmalı: ${userRole.enumValues.join(", ")}`);
  if (role !== "super_admin" && !values.tenant) fail("Süper admin dışındaki roller için --tenant <slug> gerekli");

  const db = createDb(undefined, { max: 1 });

  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) fail(`${email} zaten kayıtlı`);

  let tenantId: string | null = null;
  if (values.tenant) {
    const slug = values.tenant.trim().toLowerCase();
    const found = await db.query.tenants.findFirst({ where: eq(tenants.slug, slug) });
    if (found) {
      tenantId = found.id;
    } else {
      if (!values["tenant-name"]) fail(`"${slug}" firması yok; oluşturmak için --tenant-name verin`);
      const [created] = await db.insert(tenants).values({ slug, name: values["tenant-name"]! }).returning({ id: tenants.id });
      tenantId = created!.id;
      console.log(`Firma oluşturuldu: ${values["tenant-name"]} (${slug})`);
    }
  }

  // Okunması kolay, 20 karakter: karıştırılan karakterler (0/O, 1/l/I) yok
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(20);
  const password = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  const hash = await hashPassword(password);

  const userId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: userId, email, name, role, tenantId, emailVerified: true });
    // Better Auth e-posta/şifre hesabı: providerId "credential", accountId = userId
    await tx.insert(accounts).values({
      id: randomUUID(),
      userId,
      accountId: userId,
      providerId: "credential",
      password: hash,
    });
    await tx.insert(auditLog).values({
      tenantId,
      action: "user.create_cli",
      entityType: "user",
      entityId: userId,
      data: { email, role },
    });
  });

  console.log("\nKullanıcı oluşturuldu:");
  console.log(`  E-posta : ${email}`);
  console.log(`  Rol     : ${role}`);
  console.log(`  Parola  : ${password}`);
  console.log("\nBu parola bir daha gösterilmeyecek. Şifre yöneticinize kaydedin.\n");
  process.exit(0);
}

main().catch((err) => fail((err as Error).message));
