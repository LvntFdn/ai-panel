/**
 * "Bugün" ekranı ve sabah özet maili için ortak sorgular. Mail içeren her
 * sorgu kutu listesiyle süzülür: mailboxIds = null → firmanın tüm kutuları
 * (firma yöneticisi), [] → hiçbiri.
 */
import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "./index";
import { companies, contacts, opportunities, reviewItems, tasks, threads, users } from "./schema";

const QUIET = ["marketplace", "automated", "internal"];

function boxFilter(mailboxIds: string[] | null): SQL | undefined {
  if (mailboxIds === null) return undefined;
  if (mailboxIds.length === 0) return sql`false`;
  return inArray(threads.mailboxId, mailboxIds);
}

const threadCols = {
  id: threads.id,
  subject: threads.subject,
  lastMessageAt: threads.lastMessageAt,
  aiCategory: threads.aiCategory,
  aiPriority: threads.aiPriority,
  aiSummary: threads.aiSummary,
  assignedTo: threads.assignedTo,
  assigneeName: users.name,
  participants: threads.participants,
  companyName: companies.name,
  contactName: contacts.name,
  mailboxId: threads.mailboxId,
};

export type InsightThread = {
  id: string;
  subject: string | null;
  lastMessageAt: Date | null;
  aiCategory: string | null;
  aiPriority: "low" | "normal" | "urgent" | null;
  aiSummary: string | null;
  assignedTo: string | null;
  assigneeName: string | null;
  participants: string[];
  companyName: string | null;
  contactName: string | null;
  mailboxId: string;
};

function threadQuery(db: Db) {
  return db
    .select(threadCols)
    .from(threads)
    .leftJoin(users, eq(users.id, threads.assignedTo))
    .leftJoin(companies, eq(companies.id, threads.companyId))
    .leftJoin(contacts, eq(contacts.id, threads.contactId));
}

/** Eşikten uzun süredir yanıtsız müşteri konuşmaları (en eskisi önce). */
export async function unansweredThreads(
  db: Db,
  o: { tenantId: string; mailboxIds: string[] | null; thresholdHours: number; assignedTo?: string; limit?: number; now?: Date },
): Promise<InsightThread[]> {
  const cutoff = new Date((o.now ?? new Date()).getTime() - o.thresholdHours * 3_600_000).toISOString();
  return threadQuery(db)
    .where(
      and(
        eq(threads.tenantId, o.tenantId),
        boxFilter(o.mailboxIds),
        eq(threads.awaitingReply, true),
        eq(threads.isClosed, false),
        sql`${threads.lastMessageAt} < ${cutoff}::timestamptz`,
        or(isNull(threads.aiCategory), sql`${threads.aiCategory} NOT IN (${sql.join(QUIET.map((q) => sql`${q}`), sql`, `)})`),
        o.assignedTo ? eq(threads.assignedTo, o.assignedTo) : undefined,
      ),
    )
    .orderBy(asc(threads.lastMessageAt))
    .limit(o.limit ?? 20);
}

export async function countUnanswered(db: Db, o: { tenantId: string; mailboxIds: string[] | null; thresholdHours: number; now?: Date }): Promise<number> {
  const cutoff = new Date((o.now ?? new Date()).getTime() - o.thresholdHours * 3_600_000).toISOString();
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(threads)
    .where(
      and(
        eq(threads.tenantId, o.tenantId),
        boxFilter(o.mailboxIds),
        eq(threads.awaitingReply, true),
        eq(threads.isClosed, false),
        sql`${threads.lastMessageAt} < ${cutoff}::timestamptz`,
        or(isNull(threads.aiCategory), sql`${threads.aiCategory} NOT IN (${sql.join(QUIET.map((q) => sql`${q}`), sql`, `)})`),
      ),
    );
  return r?.n ?? 0;
}

/** Yanıt bekleyen acil konuşmalar. */
export async function urgentThreads(db: Db, o: { tenantId: string; mailboxIds: string[] | null; sinceHours?: number; limit?: number }): Promise<InsightThread[]> {
  const since = new Date(Date.now() - (o.sinceHours ?? 72) * 3_600_000).toISOString();
  return threadQuery(db)
    .where(
      and(
        eq(threads.tenantId, o.tenantId),
        boxFilter(o.mailboxIds),
        eq(threads.aiPriority, "urgent"),
        eq(threads.awaitingReply, true),
        eq(threads.isClosed, false),
        sql`${threads.lastMessageAt} >= ${since}::timestamptz`,
      ),
    )
    .orderBy(desc(threads.lastMessageAt))
    .limit(o.limit ?? 20);
}

/** Belirli tarihten beri gelen teklif istekleri. */
export async function quoteThreadsSince(db: Db, o: { tenantId: string; mailboxIds: string[] | null; since: Date; limit?: number }): Promise<InsightThread[]> {
  return threadQuery(db)
    .where(
      and(
        eq(threads.tenantId, o.tenantId),
        boxFilter(o.mailboxIds),
        eq(threads.aiCategory, "quote_request"),
        sql`${threads.lastMessageAt} >= ${o.since.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(desc(threads.lastMessageAt))
    .limit(o.limit ?? 20);
}

export type InsightTask = { id: string; title: string; dueAt: Date | null; assignedTo: string | null; assigneeName: string | null; threadId: string | null };

/** Süresi geçmiş açık görevler. assignedTo verilirse sadece o kişinin. */
export async function overdueTasks(db: Db, o: { tenantId: string; assignedTo?: string; limit?: number; now?: Date }): Promise<InsightTask[]> {
  return db
    .select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, assignedTo: tasks.assignedTo, assigneeName: users.name, threadId: tasks.threadId })
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assignedTo))
    .where(
      and(
        eq(tasks.tenantId, o.tenantId),
        eq(tasks.status, "open"),
        sql`${tasks.dueAt} < ${(o.now ?? new Date()).toISOString()}::timestamptz`,
        o.assignedTo ? eq(tasks.assignedTo, o.assignedTo) : undefined,
      ),
    )
    .orderBy(asc(tasks.dueAt))
    .limit(o.limit ?? 20);
}

export type FollowUp = { id: string; title: string; lastActivityAt: Date | null; ownerName: string | null; threadId: string | null; companyName: string | null };

/**
 * "Teklif gönderildi" aşamasında, son yazışma bizden çıkmış ve N gündür
 * müşteriden ses yok → takip et.
 */
export async function followUpOpportunities(db: Db, o: { tenantId: string; followUpDays: number; ownerId?: string; limit?: number; now?: Date }): Promise<FollowUp[]> {
  const cutoff = new Date((o.now ?? new Date()).getTime() - o.followUpDays * 86_400_000).toISOString();
  return db
    .select({
      id: opportunities.id,
      title: opportunities.title,
      lastActivityAt: opportunities.lastActivityAt,
      ownerName: users.name,
      threadId: opportunities.threadId,
      companyName: companies.name,
    })
    .from(opportunities)
    .leftJoin(users, eq(users.id, opportunities.ownerId))
    .leftJoin(companies, eq(companies.id, opportunities.companyId))
    .leftJoin(threads, eq(threads.id, opportunities.threadId))
    .where(
      and(
        eq(opportunities.tenantId, o.tenantId),
        eq(opportunities.stage, "quote_sent"),
        sql`coalesce(${opportunities.lastActivityAt}, ${opportunities.updatedAt}) < ${cutoff}::timestamptz`,
        or(isNull(threads.id), sql`${threads.lastDirection} IS DISTINCT FROM 'inbound'`),
        o.ownerId ? eq(opportunities.ownerId, o.ownerId) : undefined,
      ),
    )
    .orderBy(asc(sql`coalesce(${opportunities.lastActivityAt}, ${opportunities.updatedAt})`))
    .limit(o.limit ?? 20);
}

/** Onay bekleyen öneri sayısı (kutu erişimine göre). */
export async function pendingReviewCount(db: Db, o: { tenantId: string; mailboxIds: string[] | null }): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewItems)
    .leftJoin(threads, eq(threads.id, reviewItems.threadId))
    .where(and(eq(reviewItems.tenantId, o.tenantId), eq(reviewItems.status, "pending"), o.mailboxIds === null ? undefined : or(isNull(reviewItems.threadId), boxFilter(o.mailboxIds))));
  return r?.n ?? 0;
}
