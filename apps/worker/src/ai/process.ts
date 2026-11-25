import Anthropic from "@anthropic-ai/sdk";
import {
  buildProposal,
  prefilter,
  QUIET_CATEGORIES,
  type AiProvider,
  type Category,
  type Classification,
  type Usage,
} from "@ai-panel/ai";
import {
  aiResults,
  and,
  auditLog,
  desc,
  eq,
  inArray,
  messages,
  opportunities,
  resolveTenantSettings,
  reviewItems,
  sql,
  tenants,
  threads,
  users,
  type Db,
  type ResolvedTenantSettings,
} from "@ai-panel/db";
import { budgetState } from "./budget";
import { matchSender } from "./match";

/** Bundan eski mailler sınıflandırılır ama onay kuyruğuna öneri düşürmez (ilk yükleme seli). */
export const REVIEW_MAX_AGE_DAYS = 14;
/** Acil uyarı sadece taze mailler için (ilk yüklemede eski acil mailler uyarı yağdırmasın). */
export const ALERT_MAX_AGE_HOURS = 6;
const BATCH = 60;
const CONCURRENCY = 4;

export type UrgentInfo = {
  tenantId: string;
  threadId: string;
  messageId: string;
  mailboxId: string;
  from: string;
  subject: string | null;
  summary: string;
  category: string;
};

export type ProcessDeps = {
  db: Db;
  provider: AiProvider | null;
  log: (m: string) => void;
  onUrgent?: (info: UrgentInfo) => Promise<void>;
};

export type RunStats = { processed: number; prefiltered: number; llm: number; deferred: number; failed: number; skipped: number };

/** Sağlayıcı hatası: bu turu durdur (anahtar geçersiz, hız sınırı...). */
class StopRun extends Error {}

type Msg = typeof messages.$inferSelect;
type TenantCtx = { id: string; name: string; settings: ResolvedTenantSettings; budgetExceeded: boolean };

/** Bekleyen mailleri işler. Aynı zincirin mailleri sırayla, farklı zincirler paralel. */
export async function processPending(deps: ProcessDeps): Promise<RunStats> {
  const { db, provider } = deps;
  const statuses: ("pending" | "deferred")[] = provider ? ["pending", "deferred"] : ["pending"];
  const rows = await db
    .select({ m: messages })
    .from(messages)
    .innerJoin(tenants, eq(tenants.id, messages.tenantId))
    .where(and(inArray(messages.aiStatus, statuses), eq(tenants.isActive, true)))
    .orderBy(sql`${messages.aiStatus} = 'deferred'`, messages.sentAt)
    .limit(BATCH);

  const stats: RunStats = { processed: 0, prefiltered: 0, llm: 0, deferred: 0, failed: 0, skipped: 0 };
  if (!rows.length) return stats;

  const tenantCache = new Map<string, Promise<TenantCtx>>();
  const tenantCtx = (id: string) => {
    if (!tenantCache.has(id)) {
      tenantCache.set(
        id,
        (async () => {
          const t = await db.query.tenants.findFirst({ where: eq(tenants.id, id) });
          const b = await budgetState(db, id);
          return { id, name: t?.name ?? "", settings: resolveTenantSettings(t?.settings), budgetExceeded: b.exceeded };
        })(),
      );
    }
    return tenantCache.get(id)!;
  };

  // Zincire göre grupla
  const groups = new Map<string, Msg[]>();
  for (const { m } of rows) {
    const g = groups.get(m.threadId) ?? [];
    g.push(m);
    groups.set(m.threadId, g);
  }

  let stopped: StopRun | null = null;
  const queue = [...groups.values()];
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length && !stopped) {
      const group = queue.shift()!;
      for (const m of group) {
        if (stopped) break;
        try {
          const r = await processOne(deps, m, await tenantCtx(m.tenantId));
          stats.processed++;
          stats[r]++;
        } catch (err) {
          if (err instanceof StopRun) {
            stopped = err;
            break;
          }
          deps.log(`[ai] ${m.id.slice(0, 8)} işlenemedi: ${(err as Error).message}`);
          await db.update(messages).set({ aiError: (err as Error).message.slice(0, 500) }).where(eq(messages.id, m.id));
        }
      }
    }
  });
  await Promise.all(workers);
  if (stopped) deps.log(`[ai] tur durduruldu: ${(stopped as StopRun).message}`);
  return stats;
}

type Outcome = "prefiltered" | "llm" | "deferred" | "failed" | "skipped";

async function setStatus(db: Db, id: string, aiStatus: Msg["aiStatus"], aiError: string | null = null) {
  await db.update(messages).set({ aiStatus, aiError }).where(eq(messages.id, id));
}

export async function processOne(deps: ProcessDeps, m: Msg, t: TenantCtx): Promise<Outcome> {
  const { db, provider } = deps;

  if (m.direction === "outbound") {
    await handleOutbound(db, m);
    await setStatus(db, m.id, "skipped");
    return "skipped";
  }

  // 1) Ön filtre (LLM'siz)
  const pre = prefilter({ from: m.fromAddress, fromName: m.fromName, subject: m.subject, headers: m.headers });
  if (pre) {
    await db
      .insert(aiResults)
      .values({
        tenantId: m.tenantId,
        messageId: m.id,
        threadId: m.threadId,
        source: "prefilter",
        category: pre.category,
        priority: "low",
        summary: pre.summary,
        needsReply: false,
        extracted: { reason: pre.reason },
        confidence: 1,
      })
      .onConflictDoNothing({ target: aiResults.messageId });
    await afterResult(db, m, pre.category, false);
    await setStatus(db, m.id, "done");
    return "prefiltered";
  }

  // 2) LLM
  if (!provider) {
    await setStatus(db, m.id, "deferred", "AI anahtarı tanımlı değil (ANTHROPIC_API_KEY). Anahtar eklenince işlenecek.");
    return "deferred";
  }
  if (t.budgetExceeded) {
    await setStatus(db, m.id, "deferred", "Bu ayın AI harcama limiti doldu. Limit artırılınca ya da yeni ayda işlenecek.");
    return "deferred";
  }

  const threadSummary = await buildThreadContext(db, m);
  let result;
  try {
    result = await provider.classifyEmail({
      from: m.fromAddress,
      fromName: m.fromName,
      to: m.to.map((a) => a.address),
      subject: m.subject,
      date: m.sentAt.toISOString(),
      body: m.textBody ?? m.snippet ?? "",
      threadSummary,
      tenantName: t.name,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      await setStatus(db, m.id, "deferred", "AI anahtarı geçersiz ya da yetkisiz.");
      throw new StopRun("AI anahtarı geçersiz");
    }
    if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.UnprocessableEntityError) {
      await recordFailure(deps, m, t, "bad_request", null, err.message);
      return "failed";
    }
    // Hız sınırı, 5xx, bağlantı: mail beklemede kalır, sonraki turda yeniden denenir
    await db.update(messages).set({ aiError: `Geçici AI hatası: ${(err as Error).message}`.slice(0, 500) }).where(eq(messages.id, m.id));
    throw new StopRun(`geçici hata: ${(err as Error).message}`);
  }

  if (!result.ok) {
    await recordFailure(deps, m, t, result.reason, result.usage);
    return "failed";
  }

  const c = result.data;
  const [ar] = await db
    .insert(aiResults)
    .values({
      tenantId: m.tenantId,
      messageId: m.id,
      threadId: m.threadId,
      source: "llm",
      category: c.category,
      priority: c.priority,
      summary: c.summary,
      needsReply: c.needs_reply,
      extracted: c as unknown as Record<string, unknown>,
      confidence: c.confidence,
      model: result.usage.model,
      promptVersion: result.promptVersion,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      costUsd: result.usage.costUsd.toFixed(6),
    })
    .onConflictDoNothing({ target: aiResults.messageId })
    .returning({ id: aiResults.id });

  await afterResult(db, m, c.category, c.needs_reply);
  await setStatus(db, m.id, "done");
  if (!ar) return "llm"; // başka bir tur zaten işlemiş

  await linkAndAssign(db, m, t, c);
  if (isRecent(m.sentAt, REVIEW_MAX_AGE_DAYS * 24)) await upsertReview(db, m, t, c, ar.id);

  if (c.priority === "urgent" && !QUIET_CATEGORIES.includes(c.category) && isRecent(m.sentAt, ALERT_MAX_AGE_HOURS) && deps.onUrgent) {
    await deps
      .onUrgent({ tenantId: m.tenantId, threadId: m.threadId, messageId: m.id, mailboxId: m.mailboxId, from: m.fromName || m.fromAddress, subject: m.subject, summary: c.summary, category: c.category })
      .catch((err) => deps.log(`[ai] acil uyarı gönderilemedi: ${(err as Error).message}`));
  }
  return "llm";
}

function isRecent(d: Date, hours: number) {
  return Date.now() - d.getTime() <= hours * 3_600_000;
}

async function recordFailure(deps: ProcessDeps, m: Msg, t: TenantCtx, reason: string, usage: Usage | null, detail?: string) {
  const { db } = deps;
  const [ar] = await db
    .insert(aiResults)
    .values({
      tenantId: m.tenantId,
      messageId: m.id,
      threadId: m.threadId,
      source: "llm",
      category: "other",
      priority: "normal",
      summary: null,
      needsReply: true,
      extracted: { failed: reason, ...(detail ? { detail: detail.slice(0, 300) } : {}) },
      confidence: 0,
      model: usage?.model ?? null,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      costUsd: (usage?.costUsd ?? 0).toFixed(6),
    })
    .onConflictDoNothing({ target: aiResults.messageId })
    .returning({ id: aiResults.id });
  await setStatus(db, m.id, "failed", `AI çıktısı kullanılamadı (${reason}). Mail onay kuyruğunda elle sınıflandırılabilir.`);
  if (ar && isRecent(m.sentAt, REVIEW_MAX_AGE_DAYS * 24)) await upsertReview(db, m, t, null, ar.id, reason);
}

/**
 * Uzun zincirde son mesajdan önceki mesajların kısa özeti (yeni LLM çağrısı
 * yapmadan: önceki AI özetleri ya da mail önizlemeleri).
 */
async function buildThreadContext(db: Db, m: Msg): Promise<string | null> {
  const prev = await db
    .select({ direction: messages.direction, from: messages.fromName, addr: messages.fromAddress, sentAt: messages.sentAt, snippet: messages.snippet, summary: aiResults.summary })
    .from(messages)
    .leftJoin(aiResults, eq(aiResults.messageId, messages.id))
    .where(and(eq(messages.threadId, m.threadId), sql`${messages.sentAt} < ${m.sentAt.toISOString()}::timestamptz`, sql`${messages.id} <> ${m.id}`))
    .orderBy(desc(messages.sentAt))
    .limit(6);
  if (!prev.length) return null;
  return prev
    .reverse()
    .map((p) => `[${p.direction === "outbound" ? "Firma" : "Müşteri"}] ${p.from || p.addr} (${p.sentAt.toISOString().slice(0, 10)}): ${(p.summary || p.snippet || "").slice(0, 240)}`)
    .join("\n");
}

/** Zincirin AI alanlarını günceller; son mail yanıt gerektirmiyorsa "yanıt bekliyor"u kaldırır. */
async function afterResult(db: Db, m: Msg, category: string, needsReply: boolean) {
  const quiet = sql.join(
    QUIET_CATEGORIES.map((c) => sql`${c}`),
    sql`, `,
  );
  await db.execute(sql`
    UPDATE threads SET ai_category = r.category, ai_priority = r.priority, ai_summary = r.summary, ai_updated_at = now()
    FROM (
      SELECT ar.category, ar.priority, ar.summary
      FROM ai_results ar JOIN messages mm ON mm.id = ar.message_id
      WHERE ar.thread_id = ${m.threadId} AND mm.direction = 'inbound' AND coalesce(ar.confidence, 1) > 0
      ORDER BY (ar.category IN (${quiet})), mm.sent_at DESC
      LIMIT 1
    ) r
    WHERE threads.id = ${m.threadId}`);

  const quietCat = QUIET_CATEGORIES.includes(category as Category);
  if (quietCat || !needsReply) {
    // Sadece bu mail zincirin son maili ise (ör. "teşekkürler" ya da otomatik bildirim)
    await db
      .update(threads)
      .set({ awaitingReply: false })
      .where(and(eq(threads.id, m.threadId), eq(threads.lastDirection, "inbound"), sql`${threads.lastMessageAt} <= ${m.sentAt.toISOString()}::timestamptz`));
  }
}

/** Var olan firma/kişiye bağlar, açık fırsatı tazeler, otomatik atama kurallarını uygular. */
async function linkAndAssign(db: Db, m: Msg, t: TenantCtx, c: Classification) {
  const thread = await db.query.threads.findFirst({ where: eq(threads.id, m.threadId) });
  if (!thread) return;
  const match = await matchSender(db, m.tenantId, m.fromAddress);

  const patch: Partial<typeof threads.$inferInsert> = {};
  if (!thread.contactId && match.contactId) patch.contactId = match.contactId;
  if (!thread.companyId && match.companyId) patch.companyId = match.companyId;

  // Bu zincire bağlı fırsat: müşteri yanıt verdiyse "Teklif gönderildi" → "Görüşme"
  const linked = await db.query.opportunities.findFirst({
    where: and(eq(opportunities.threadId, m.threadId), inArray(opportunities.stage, ["new", "preparing_quote", "quote_sent", "negotiation"])),
  });
  if (linked) {
    const moveToNegotiation = linked.stage === "quote_sent";
    await db
      .update(opportunities)
      .set({ lastActivityAt: m.sentAt, ...(moveToNegotiation ? { stage: "negotiation" as const } : {}) })
      .where(eq(opportunities.id, linked.id));
    if (moveToNegotiation) {
      await db.insert(auditLog).values({
        tenantId: m.tenantId,
        action: "opportunity.auto_stage",
        entityType: "opportunity",
        entityId: linked.id,
        data: { from: "quote_sent", to: "negotiation", reason: "customer_replied", messageId: m.id },
      });
    }
  }

  if (!thread.assignedTo) {
    let assignee: string | null = null;
    const oppId = linked?.id ?? match.openOpportunityId;
    if (oppId) {
      const o = await db.query.opportunities.findFirst({ where: eq(opportunities.id, oppId), columns: { ownerId: true } });
      assignee = o?.ownerId ?? null;
    }
    if (!assignee) {
      const rule = t.settings.assignmentRules.find((r) => (!r.category || r.category === c.category) && (!r.mailboxId || r.mailboxId === m.mailboxId));
      assignee = rule?.userId ?? null;
    }
    if (assignee) {
      const u = await db.query.users.findFirst({ where: and(eq(users.id, assignee), eq(users.tenantId, m.tenantId), eq(users.isActive, true)), columns: { id: true } });
      if (u) patch.assignedTo = u.id;
    }
  }

  if (Object.keys(patch).length) await db.update(threads).set(patch).where(eq(threads.id, m.threadId));
}

/** Zincir başına tek bekleyen öneri: varsa en yeni maile göre güncellenir. */
async function upsertReview(db: Db, m: Msg, t: TenantCtx, c: Classification | null, aiResultId: string, failedReason?: string) {
  const match = await matchSender(db, m.tenantId, m.fromAddress);
  const built = buildProposal({
    classification: c,
    failedReason,
    match,
    from: { address: m.fromAddress, name: m.fromName },
    subject: m.subject,
    confidenceThreshold: t.settings.confidenceThreshold,
  });
  if (!built) return;
  if (c && t.settings.disabledCategories.includes(c.category) && !built.proposal.reasons.includes("low_confidence")) return;

  const existing = await db.query.reviewItems.findFirst({
    where: and(eq(reviewItems.tenantId, m.tenantId), eq(reviewItems.threadId, m.threadId), eq(reviewItems.status, "pending")),
    columns: { id: true },
  });
  const values = { kind: built.kind, proposal: built.proposal as unknown as Record<string, unknown>, messageId: m.id, aiResultId };
  if (existing) {
    await db.update(reviewItems).set(values).where(eq(reviewItems.id, existing.id));
  } else {
    await db.insert(reviewItems).values({ tenantId: m.tenantId, threadId: m.threadId, ...values });
  }
}

/**
 * Gönderilmişler'de yanıt görülünce: zincire bağlı fırsat "Yeni talep" ya da
 * "Teklif hazırlanıyor" aşamasındaysa "Teklif gönderildi"ye geçer.
 */
async function handleOutbound(db: Db, m: Msg) {
  const opps = await db
    .select({ id: opportunities.id, stage: opportunities.stage, createdAt: opportunities.createdAt })
    .from(opportunities)
    .where(and(eq(opportunities.threadId, m.threadId), inArray(opportunities.stage, ["new", "preparing_quote", "quote_sent", "negotiation"])));
  for (const o of opps) {
    const advance = (o.stage === "new" || o.stage === "preparing_quote") && m.sentAt >= o.createdAt;
    await db
      .update(opportunities)
      .set({ lastActivityAt: m.sentAt, ...(advance ? { stage: "quote_sent" as const } : {}) })
      .where(eq(opportunities.id, o.id));
    if (advance) {
      await db.insert(auditLog).values({
        tenantId: m.tenantId,
        action: "opportunity.auto_stage",
        entityType: "opportunity",
        entityId: o.id,
        data: { from: o.stage, to: "quote_sent", reason: "reply_sent", messageId: m.id },
      });
    }
  }
}

