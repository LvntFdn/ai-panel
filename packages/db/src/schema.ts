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
/** messages.ai_status: pending = sırada, deferred = AI limiti/anahtar yok, sonra denenecek. */
export const aiStatus = pgEnum("ai_status", ["pending", "done", "skipped", "failed", "deferred"]);
export const notificationStatus = pgEnum("notification_status", ["sent", "skipped", "failed"]);
export const reviewStatus = pgEnum("review_status", [
  "pending",
  "approved",
  "corrected",
  "rejected",
]);

/* ---------------------------------------------------------------- tenants */

/** Otomatik atama kuralı: kategori ve/veya kutu eşleşirse konuşma bu kullanıcıya atanır. */
export type AssignmentRule = { category?: string | null; mailboxId?: string | null; userId: string };

/** tenants.settings içeriği. Eksik alanlar resolveTenantSettings ile varsayılana tamamlanır. */
export type TenantSettings = {
  /** Bu kadar saat yanıtsız kalan müşteri maili uyarı üretir. */
  replyThresholdHours?: number;
  /** "Teklif gönderildi" aşamasında bu kadar gün cevap gelmezse "takip et". */
  followUpDays?: number;
  /** Mesai: "09:00"–"18:00", 1=Pzt … 7=Paz. Raporlarda ve uyarılarda kullanılır. */
  workHours?: { start: string; end: string; days: number[] };
  /** AI sınıflandırma güveni bunun altındaysa onay kuyruğuna düşer. */
  confidenceThreshold?: number;
  /** Firmanın kapattığı kategoriler (AI yine de seçebilir, panelde "diğer" görünür). */
  disabledCategories?: string[];
  /** Kategori adlarını firmaya özel değiştirmek için. */
  categoryLabels?: Record<string, string>;
  assignmentRules?: AssignmentRule[];
  digest?: { enabled?: boolean; hour?: number };
  urgentAlerts?: boolean;
  unansweredAlerts?: boolean;
  /** Mesaj gövdelerinin saklanma süresi (ay). */
  retentionMonths?: number;
};

export const TENANT_SETTINGS_DEFAULTS = {
  replyThresholdHours: 24,
  followUpDays: 3,
  workHours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] },
  confidenceThreshold: 0.7,
  disabledCategories: [] as string[],
  categoryLabels: {} as Record<string, string>,
  assignmentRules: [] as AssignmentRule[],
  digest: { enabled: true, hour: 8 },
  urgentAlerts: true,
  unansweredAlerts: true,
  retentionMonths: 12,
};

export type ResolvedTenantSettings = typeof TENANT_SETTINGS_DEFAULTS;

export function resolveTenantSettings(raw: unknown): ResolvedTenantSettings {
  const s = (raw && typeof raw === "object" ? raw : {}) as TenantSettings;
  const d = TENANT_SETTINGS_DEFAULTS;
  const num = (v: unknown, def: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  return {
    replyThresholdHours: num(s.replyThresholdHours, d.replyThresholdHours, 1, 24 * 14),
    followUpDays: num(s.followUpDays, d.followUpDays, 1, 60),
    workHours: s.workHours && Array.isArray(s.workHours.days) ? s.workHours : d.workHours,
    confidenceThreshold: num(s.confidenceThreshold, d.confidenceThreshold, 0, 1),
    disabledCategories: Array.isArray(s.disabledCategories) ? s.disabledCategories : [],
    categoryLabels: s.categoryLabels && typeof s.categoryLabels === "object" ? s.categoryLabels : {},
    assignmentRules: Array.isArray(s.assignmentRules) ? s.assignmentRules.filter((r) => r && typeof r.userId === "string") : [],
    digest: { enabled: s.digest?.enabled ?? d.digest.enabled, hour: num(s.digest?.hour, d.digest.hour, 0, 23) },
    urgentAlerts: s.urgentAlerts ?? d.urgentAlerts,
    unansweredAlerts: s.unansweredAlerts ?? d.unansweredAlerts,
    retentionMonths: num(s.retentionMonths, d.retentionMonths, 1, 120),
  };
}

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
  settings: jsonb().$type<TenantSettings>().notNull().default({}),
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
    /** Sabah özet maili alır mı? */
    receiveDigest: boolean().notNull().default(true),
    /** Acil / yanıtsız uyarı maillerini alır mı? */
    receiveAlerts: boolean().notNull().default(true),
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
    /** Son müşteri mailinin AI sonucu (liste ekranları için kopya). */
    aiCategory: text(),
    aiPriority: priority(),
    aiSummary: text(),
    aiUpdatedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.tenantId, t.lastMessageAt),
    index().on(t.tenantId, t.aiCategory),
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
    aiStatus: aiStatus().notNull().default("pending"),
    aiError: text(),
    /** Saklama süresi dolunca gövde silinir; zarf bilgisi kalır. */
    bodyPurgedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.mailboxId, t.messageId),
    index().on(t.aiStatus, t.createdAt),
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
    /** AI'ın çıkardığı ürünler: [{ name, quantity, size, color }] */
    products: jsonb().$type<{ name: string; quantity: number | null; size: string | null; color: string | null }[]>().notNull().default([]),
    notes: text(),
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

/* -------------------------------------------------------- daily_summaries */

/** Sabah özeti: Bugün ekranında ve özet mailinde gösterilir. */
export const dailySummaries = pgTable(
  "daily_summaries",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Europe/Istanbul tarihine göre "YYYY-MM-DD". */
    day: text().notNull(),
    /** AI özeti (AI kapalıysa null). */
    summary: text(),
    stats: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    model: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    costUsd: numeric({ precision: 12, scale: 6 }).notNull().default("0"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.day)],
);

/* ------------------------------------------------------- notification_log */

/** Gönderilen bildirimler; (tenant, kind, key) tekil olduğu için aynı uyarı iki kez gitmez. */
export const notificationLog = pgTable(
  "notification_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** "digest", "urgent", "unanswered" */
    kind: text().notNull(),
    key: text().notNull(),
    recipients: text().array().notNull().default(sql`'{}'::text[]`),
    status: notificationStatus().notNull(),
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.kind, t.key), index().on(t.tenantId, t.createdAt)],
);
