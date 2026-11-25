import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { accounts, auditLog, sessions, users, verifications } from "@ai-panel/db";
import { db } from "./db";

function createAuth() {
  return betterAuth({
    appName: "AI Operasyon Paneli",
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db(), {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    emailAndPassword: {
      enabled: true,
      // Kayıt kapalı: kullanıcıları yönetici (veya create-user komutu) ekler.
      disableSignUp: true,
      minPasswordLength: 10,
    },
    user: {
      additionalFields: {
        tenantId: { type: "string", required: false, input: false },
        role: { type: "string", required: true, defaultValue: "viewer", input: false },
        isActive: { type: "boolean", required: false, defaultValue: true, input: false },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 gün
      updateAge: 60 * 60 * 24, // günde bir uzat
    },
    rateLimit: {
      enabled: true,
      storage: "memory", // tek web örneği; çoğalınca Redis'e taşınır
      window: 60,
      max: 100,
      // Giriş deneme sınırı: dakikada 5
      customRules: { "/sign-in/email": { window: 60, max: 5 } },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            // Pasif kullanıcı ya da pasif firmanın kullanıcısı oturum açamaz
            const user = await db().query.users.findFirst({
              where: (u, { eq }) => eq(u.id, session.userId),
              columns: { isActive: true, tenantId: true },
            });
            if (!user?.isActive) return false;
            if (user.tenantId) {
              const t = await db().query.tenants.findFirst({ where: (x, { eq }) => eq(x.id, user.tenantId!), columns: { isActive: true } });
              if (!t?.isActive) return false;
            }
            return { data: session };
          },
          after: async (session) => {
            const user = await db().query.users.findFirst({
              where: (u, { eq }) => eq(u.id, session.userId),
              columns: { tenantId: true },
            });
            await db().insert(auditLog).values({
              tenantId: user?.tenantId ?? null,
              actorId: session.userId,
              action: "auth.sign_in",
              entityType: "session",
              entityId: session.id,
              ipAddress: session.ipAddress ?? null,
            });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const g = globalThis as unknown as { __auth?: Auth };

/** Tembel oluşturma: `next build` sırasında DATABASE_URL olmadan modül yüklenebilsin. */
export function getAuth(): Auth {
  g.__auth ??= createAuth();
  return g.__auth;
}
