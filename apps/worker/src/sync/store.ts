import { and, eq, messages, sql, threads, type Db } from "@ai-panel/db";
import { isAutomated, type ParsedEmail } from "./parse";
import { isGenericSubject, normalizeSubject, participantsOf } from "./thread";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type MailboxRef = { id: string; tenantId: string; email: string };
export type Direction = "inbound" | "outbound";

/** Konu ile bağlanacak zincirin en fazla bu kadar eski olabileceği gün sayısı. */
const SUBJECT_THREAD_WINDOW_DAYS = 45;

function textArray(items: string[]) {
  if (items.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(
    items.map((i) => sql`${i}`),
    sql`, `,
  )}]::text[]`;
}

async function findThread(tx: Tx, mb: MailboxRef, p: ParsedEmail, norm: string, people: string[]): Promise<string | null> {
  // 1) Bu mail bir önceki maile yanıt mı? (In-Reply-To / References)
  const refs = [...new Set([p.inReplyTo, ...p.references].filter((r): r is string => !!r))].slice(-30);
  if (refs.length) {
    const hit = await tx
      .select({ threadId: messages.threadId })
      .from(messages)
      .where(and(eq(messages.mailboxId, mb.id), sql`${messages.messageId} = ANY(${textArray(refs)})`))
      .orderBy(sql`${messages.sentAt} desc`)
      .limit(1);
    if (hit[0]) return hit[0].threadId;
  }

  // 2) Daha önce kaydedilmiş bir yanıt bu maile mi atıf yapıyor? (Gönderilmişler sonra işlenince)
  const reverse = await tx
    .select({ threadId: messages.threadId })
    .from(messages)
    .where(
      and(
        eq(messages.mailboxId, mb.id),
        sql`(${messages.inReplyTo} = ${p.messageId} OR ${p.messageId} = ANY(${messages.references}))`,
      ),
    )
    .limit(1);
  if (reverse[0]) return reverse[0].threadId;

  // 3) Başlıklar yoksa: aynı (temizlenmiş) konu + ortak katılımcı + yakın tarih
  if (!isGenericSubject(norm) && people.length) {
    const since = new Date(p.sentAt.getTime() - SUBJECT_THREAD_WINDOW_DAYS * 86_400_000).toISOString();
    const bySubject = await tx
      .select({ id: threads.id })
      .from(threads)
      .where(
        and(
          eq(threads.mailboxId, mb.id),
          eq(threads.normalizedSubject, norm),
          sql`${threads.lastMessageAt} >= ${since}::timestamptz`,
          sql`${threads.participants} && ${textArray(people)}`,
        ),
      )
      .orderBy(sql`${threads.lastMessageAt} desc`)
      .limit(1);
    if (bySubject[0]) return bySubject[0].id;
  }
  return null;
}

/**
 * Maili kaydeder ve zincirine bağlar. Aynı (mailbox, Message-ID) zaten varsa
 * hiçbir şey yapmaz ve false döner (çift kayıt engeli).
 */
export async function storeMessage(
  db: Db,
  mb: MailboxRef,
  folder: string,
  uid: number,
  p: ParsedEmail,
  direction: Direction,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const dup = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.mailboxId, mb.id), eq(messages.messageId, p.messageId)))
      .limit(1);
    if (dup[0]) return false;

    const norm = normalizeSubject(p.subject);
    const people = participantsOf(
      [p.from.address, ...p.to.map((a) => a.address), ...p.cc.map((a) => a.address)],
      mb.email,
    );

    let threadId = await findThread(tx, mb, p, norm, people);
    if (!threadId) {
      const [t] = await tx
        .insert(threads)
        .values({ tenantId: mb.tenantId, mailboxId: mb.id, subject: p.subject, normalizedSubject: norm, participants: people })
        .returning({ id: threads.id });
      threadId = t!.id;
    }

    const inserted = await tx
      .insert(messages)
      .values({
        tenantId: mb.tenantId,
        mailboxId: mb.id,
        threadId,
        folder,
        imapUid: uid,
        messageId: p.messageId,
        inReplyTo: p.inReplyTo,
        references: p.references,
        direction,
        fromAddress: p.from.address,
        fromName: p.from.name ?? null,
        to: p.to,
        cc: p.cc,
        subject: p.subject,
        sentAt: p.sentAt,
        textBody: p.text,
        snippet: p.snippet,
        attachments: p.attachments,
        headers: p.headers,
      })
      .onConflictDoNothing({ target: [messages.mailboxId, messages.messageId] })
      .returning({ id: messages.id });
    if (!inserted[0]) return false;

    // Müşteriden gelen ve otomatik olmayan son mail → yanıt bekleniyor
    const needsReply = direction === "inbound" && !isAutomated(p);

    // Zincir özetini güncelle. SET ifadeleri satırın ESKİ değerlerini görür.
    const at = sql`${p.sentAt.toISOString()}::timestamptz`;
    const isLatest = sql`(${threads.lastMessageAt} IS NULL OR ${at} >= ${threads.lastMessageAt})`;
    await tx
      .update(threads)
      .set({
        messageCount: sql`${threads.messageCount} + 1`,
        participants: sql`ARRAY(SELECT DISTINCT unnest(${threads.participants} || ${textArray(people)}))`,
        firstMessageAt: sql`LEAST(COALESCE(${threads.firstMessageAt}, ${at}), ${at})`,
        lastMessageAt: sql`GREATEST(COALESCE(${threads.lastMessageAt}, ${at}), ${at})`,
        lastDirection: sql`CASE WHEN ${isLatest} THEN ${direction}::message_direction ELSE ${threads.lastDirection} END`,
        // Son mail müşteriden geldiyse yanıt bekleniyor
        awaitingReply: sql`CASE WHEN ${isLatest} THEN ${needsReply} ELSE ${threads.awaitingReply} END`,
        subject: sql`COALESCE(${threads.subject}, ${p.subject})`,
      })
      .where(eq(threads.id, threadId));

    return true;
  });
}
