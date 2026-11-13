/**
 * MVP veri modeli. Kural: iş verisi taşıyan her tabloda tenant_id vardır ve
 * her sorgu tenant (+ gerekiyorsa kutu erişimi) ile süzülür.
 *
 * Better Auth tabloları (users, sessions, accounts, verifications) onun
 * beklediği alan adlarını kullanır; kimlikleri text'tir. İş tablolarında uuid.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ------------------------------------------------------------------ enums */

export const userRole = pgEnum("user_role", [
  "super_admin", // biz
  "tenant_admin", // firma yöneticisi
  "sales",
  "support", // müşteri hizmetleri
  "viewer",
]);

export const mailboxAuthType = pgEnum("mailbox_auth_type", ["password", "oauth2"]);
export const mailboxStatus = pgEnum("mailbox_status", ["active", "paused", "error"]);
/** auth: kullanıcı müdahalesi gerekir, otomatik yeniden denenmez (hesap kilitlenmesin). */
export const mailboxErrorKind = pgEnum("mailbox_error_kind", ["auth", "connection", "other"]);
export const messageDirection = pgEnum("message_direction", ["inbound", "outbound"]);
export const priority = pgEnum("priority", ["low", "normal", "urgent"]);
export const aiSource = pgEnum("ai_source", ["prefilter", "llm"]);
export const taskStatus = pgEnum("task_status", ["open", "done", "cancelled"]);
export const recordSource = pgEnum("record_source", ["manual", "ai"]);
export const opportunityStage = pgEnum("opportunity_stage", [
  "new", // Yeni talep
  "preparing_quote", // Teklif hazırlanıyor
  "quote_sent", // Teklif gönderildi
  "negotiation", // Görüşme
  "won",
  "lost",
]);
export const reviewStatus = pgEnum("review_status", [
  "pending",
  "approved",
  "corrected",
  "rejected",
]);

/* ---------------------------------------------------------------- tenants */

export const tenants = pgTable("tenants", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  plan: text().notNull().default("pilot"),
  isActive: boolean().notNull().default(true),
  pilotEndsAt: timestamp({ withTimezone: true }),
  /** Aylık AI harcama limiti (USD). null = limitsiz. */
  monthlyAiBudgetUsd: numeric({ precision: 10, scale: 2 }),
  /** Mesai, yanıt eşiği (saat) vb. firma ayarları. */
  settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------- users + Better Auth */

export const users = pgTable(
  "users",
  {
    id: text().primaryKey(),
    /** Süper admin için null. */
    tenantId: uuid().references(() => tenants.id, { onDelete: "cascade" }),
    role: userRole().notNull().default("viewer"),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    /** "Firma olarak görüntüle" (süper admin) için. */
    impersonatedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable("verifications", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* -------------------------------------------------------------- mailboxes */

/** Klasör bazında IMAP senkron durumu: { "INBOX": { uidValidity, lastUid } } */
export type MailboxSyncState = Record<string, { uidValidity: string; lastUid: number }>;

export const mailboxes = pgTable(
  "mailboxes",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text().notNull(),
    displayName: text(),
    imapHost: text().notNull(),
    imapPort: integer().notNull().default(993),
    imapSecure: boolean().notNull().default(true),
    username: text().notNull(),
    authType: mailboxAuthType().notNull().default("password"),
    /** AES-256-GCM: base64(iv | authTag | ciphertext). Anahtar sadece env'de. */
    secretEnc: text().notNull(),
    inboxFolder: text().notNull().default("INBOX"),
    sentFolder: text(),
    syncState: jsonb().$type<MailboxSyncState>().notNull().default({}),
    status: mailboxStatus().notNull().default("active"),
    lastError: text(),
    errorKind: mailboxErrorKind(),
    consecutiveFailures: integer().notNull().default(0),
    lastSyncedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.email)],
);

export const mailboxAccess = pgTable(
  "mailbox_access",
  {
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    mailboxId: uuid()
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.userId] }), index().on(t.userId)],
);

/* ------------------------------------------------------ companies/contacts */

export const companies = pgTable(
  "companies",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** E-posta alan adı; eşleştirme için. Genel sağlayıcılar (gmail vb.) için null. */
    domain: text(),
    phone: text(),
    notes: text(),
    source: recordSource().notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex()
      .on(t.tenantId, t.domain)
      .where(sql`${t.domain} is not null`),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    companyId: uuid().references(() => companies.id, { onDelete: "set null" }),
    name: text(),
    email: text().notNull(),
    phone: text(),
    notes: text(),
    source: recordSource().notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.email), index().on(t.companyId)],
);

/* ------------------------------------------------------- threads/messages */

export const threads = pgTable(
  "threads",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    mailboxId: uuid()
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    subject: text(),
    /** "Re:/Fwd:/YNT:" temizlenmiş konu; Message-ID yoksa zincirleme için. */
    normalizedSubject: text(),
    participants: text().array().notNull().default(sql`'{}'::text[]`),
    companyId: uuid().references(() => companies.id, { onDelete: "set null" }),
    contactId: uuid().references(() => contacts.id, { onDelete: "set null" }),
    assignedTo: text().references(() => users.id, { onDelete: "set null" }),
    messageCount: integer().notNull().default(0),
    firstMessageAt: timestamp({ withTimezone: true }),
    lastMessageAt: timestamp({ withTimezone: true }),
    lastDirection: messageDirection(),
    /** Son mesaj müşteriden geldiyse ve henüz yanıtlanmadıysa true. */
    awaitingReply: boolean().notNull().default(false),
    isClosed: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.tenantId, t.lastMessageAt),
    index().on(t.mailboxId, t.normalizedSubject),
    index().on(t.tenantId, t.awaitingReply),
  ],
);

export type AttachmentMeta = { filename: string | null; contentType: string; size: number };
export type Address = { address: string; name?: string };

export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    mailboxId: uuid()
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    threadId: uuid()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    folder: text().notNull(),
    imapUid: bigint({ mode: "number" }).notNull(),
    /** Message-ID başlığı; yoksa senkron sırasında sentetik üretilir. */
    messageId: text().notNull(),
    inReplyTo: text(),
    references: text().array().notNull().default(sql`'{}'::text[]`),
    direction: messageDirection().notNull(),
    fromAddress: text().notNull(),
    fromName: text(),
    to: jsonb().$type<Address[]>().notNull().default([]),
    cc: jsonb().$type<Address[]>().notNull().default([]),
    subject: text(),
    sentAt: timestamp({ withTimezone: true }).notNull(),
    textBody: text(),
    snippet: text(),
    /** Sadece meta; dosyaların kendisi saklanmaz. */
    attachments: jsonb().$type<AttachmentMeta[]>().notNull().default([]),
    /** Ön filtre için seçili başlıklar (List-Unsubscribe, Auto-Submitted, ...). */
    headers: jsonb().$type<Record<string, string>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.mailboxId, t.messageId),
    index().on(t.threadId, t.sentAt),
    index().on(t.tenantId, t.sentAt),
  ],
);

/* ------------------------------------------------------------- ai_results */

export const aiResults = pgTable(
  "ai_results",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    messageId: uuid()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    threadId: uuid()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    source: aiSource().notNull(),
    category: text().notNull(),
    priority: priority().notNull().default("normal"),
    summary: text(),
    needsReply: boolean().notNull().default(false),
    /** Şemaya uyan tam çıktı (müşteri, ürünler, sipariş no, önerilen görev...). */
    extracted: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    confidence: real(),
    model: text(),
    promptVersion: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    costUsd: numeric({ precision: 12, scale: 6 }).notNull().default("0"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.messageId), index().on(t.tenantId, t.createdAt)],
);

/* ---------------------------------------------------- opportunities/tasks */

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    title: text().notNull(),
    stage: opportunityStage().notNull().default("new"),
    amount: numeric({ precision: 14, scale: 2 }),
    currency: text().notNull().default("TRY"),
    companyId: uuid().references(() => companies.id, { onDelete: "set null" }),
    contactId: uuid().references(() => contacts.id, { onDelete: "set null" }),
    threadId: uuid().references(() => threads.id, { onDelete: "set null" }),
    ownerId: text().references(() => users.id, { onDelete: "set null" }),
    expectedCloseAt: timestamp({ withTimezone: true }),
    lastActivityAt: timestamp({ withTimezone: true }),
    lostReason: text(),
    source: recordSource().notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId, t.stage)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    title: text().notNull(),
    description: text(),
    status: taskStatus().notNull().default("open"),
    dueAt: timestamp({ withTimezone: true }),
    assignedTo: text().references(() => users.id, { onDelete: "set null" }),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    threadId: uuid().references(() => threads.id, { onDelete: "set null" }),
    opportunityId: uuid().references(() => opportunities.id, { onDelete: "set null" }),
    companyId: uuid().references(() => companies.id, { onDelete: "set null" }),
    contactId: uuid().references(() => contacts.id, { onDelete: "set null" }),
    source: recordSource().notNull().default("manual"),
    completedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId, t.status, t.dueAt), index().on(t.assignedTo)],
);

/* ----------------------------------------------------------- review_items */

export const reviewItems = pgTable(
  "review_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Örn. "new_customer_with_opportunity", "create_task", "link_thread", "low_confidence". */
    kind: text().notNull(),
    status: reviewStatus().notNull().default("pending"),
    /** AI'ın önerdiği kayıtlar; onaylanınca oluşturulur. */
    proposal: jsonb().$type<Record<string, unknown>>().notNull(),
    /** Kullanıcının düzelttiği hali (kalite ölçümü için). */
    correction: jsonb().$type<Record<string, unknown>>(),
    threadId: uuid().references(() => threads.id, { onDelete: "cascade" }),
    messageId: uuid().references(() => messages.id, { onDelete: "cascade" }),
    aiResultId: uuid().references(() => aiResults.id, { onDelete: "set null" }),
    reviewedBy: text().references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.status, t.createdAt)],
);

/* -------------------------------------------------------------- audit_log */

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    /** Sistem/süper admin olayları için null olabilir. */
    tenantId: uuid().references(() => tenants.id, { onDelete: "cascade" }),
    actorId: text().references(() => users.id, { onDelete: "set null" }),
    /** Örn. "review.approve", "mailbox.create", "user.role_change". */
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt)],
);
