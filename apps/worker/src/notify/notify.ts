import { categoryLabel, type AiProvider, type DigestItem } from "@ai-panel/ai";
import {
  aiResults,
  and,
  dailySummaries,
  desc,
  eq,

  mailboxAccess,
  messages,
  notificationLog,
  resolveTenantSettings,
  sql,
  tenants,
  threads,
  users,
  type Db,
} from "@ai-panel/db";
import {
  countUnanswered,
  followUpOpportunities,
  overdueTasks,
  pendingReviewCount,
  quoteThreadsSince,
  unansweredThreads,
  urgentThreads,
} from "@ai-panel/db/insights";
import { budgetState } from "../ai/budget";
import type { UrgentInfo } from "../ai/process";
import { appUrl, esc, layout, section, type Mailer } from "./mailer";
import { inWorkHours, localNow } from "./time";

type Log = (m: string) => void;
export type NotifyDeps = { db: Db; mailer: Mailer | null; provider: AiProvider | null; log: Log };

type Recipient = { id: string; email: string; name: string; role: string };

/**
 * (tenant, kind, key) için ilk kez mi? Satırı yazar; zaten varsa false.
 * Önce kayıt, sonra gönderim: çökme olursa uyarı tekrar gitmez (kaçırma yerine
 * tekrar göndermemeyi seçiyoruz; durum "failed" kalır ve sistem ekranında görünür).
 */
async function claim(db: Db, tenantId: string, kind: string, key: string): Promise<string | null> {
  const [row] = await db
    .insert(notificationLog)
    .values({ tenantId, kind, key, status: "skipped" })
    .onConflictDoNothing({ target: [notificationLog.tenantId, notificationLog.kind, notificationLog.key] })
    .returning({ id: notificationLog.id });
  return row?.id ?? null;
}

async function deliver(d: NotifyDeps, logId: string, to: Recipient[], subject: string, html: string, text: string) {
  const emails = [...new Set(to.map((r) => r.email))];
  if (!d.mailer) {
    await d.db.update(notificationLog).set({ status: "skipped", recipients: emails, error: "SMTP tanımlı değil" }).where(eq(notificationLog.id, logId));
    return;
  }
  if (!emails.length) {
    await d.db.update(notificationLog).set({ status: "skipped", error: "alıcı yok" }).where(eq(notificationLog.id, logId));
    return;
  }
  try {
    await d.mailer.send({ to: emails, subject, html, text });
    await d.db.update(notificationLog).set({ status: "sent", recipients: emails, error: null }).where(eq(notificationLog.id, logId));
  } catch (err) {
    await d.db.update(notificationLog).set({ status: "failed", recipients: emails, error: (err as Error).message.slice(0, 500) }).where(eq(notificationLog.id, logId));
    d.log(`[notify] gönderilemedi: ${(err as Error).message}`);
  }
}

async function tenantUsers(db: Db, tenantId: string, pref: "digest" | "alerts"): Promise<Recipient[]> {
  return db
    .select({ id: users.id, email: users.email, name: users.name, role: users.role })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true), pref === "digest" ? eq(users.receiveDigest, true) : eq(users.receiveAlerts, true)));
}

/** Kullanıcının görebildiği kutular; firma yöneticisi için null (hepsi). */
async function visibleBoxes(db: Db, tenantId: string, u: Recipient): Promise<string[] | null> {
  if (u.role === "tenant_admin") return null;
  const rows = await db.select({ id: mailboxAccess.mailboxId }).from(mailboxAccess).where(and(eq(mailboxAccess.tenantId, tenantId), eq(mailboxAccess.userId, u.id)));
  return rows.map((r) => r.id);
}

/** Bir kutuyu görebilen alıcılar (kutu erişimi kuralı bildirimlerde de geçerli). */
async function recipientsForMailbox(db: Db, tenantId: string, mailboxId: string, candidates: Recipient[]): Promise<Recipient[]> {
  const access = new Set(
    (await db.select({ id: mailboxAccess.userId }).from(mailboxAccess).where(and(eq(mailboxAccess.tenantId, tenantId), eq(mailboxAccess.mailboxId, mailboxId)))).map((r) => r.id),
  );
  return candidates.filter((u) => u.role === "tenant_admin" || access.has(u.id));
}

const threadLink = (id: string) => `${appUrl()}/gelen-kutusu/${id}`;

/* ------------------------------------------------------------- acil uyarı */

export async function sendUrgentAlert(d: NotifyDeps, info: UrgentInfo) {
  const t = await d.db.query.tenants.findFirst({ where: eq(tenants.id, info.tenantId) });
  if (!t || !resolveTenantSettings(t.settings).urgentAlerts) return;
  const logId = await claim(d.db, info.tenantId, "urgent", info.messageId);
  if (!logId) return;

  const thread = await d.db.query.threads.findFirst({ where: eq(threads.id, info.threadId), columns: { assignedTo: true } });
  const all = await recipientsForMailbox(d.db, info.tenantId, info.mailboxId, await tenantUsers(d.db, info.tenantId, "alerts"));
  // Atanan kişi varsa ona + yöneticilere; yoksa kutuyu gören satış/MH ve yöneticilere
  const to = thread?.assignedTo
    ? all.filter((u) => u.id === thread.assignedTo || u.role === "tenant_admin")
    : all.filter((u) => ["tenant_admin", "sales", "support"].includes(u.role));

  const subject = `Acil: ${info.subject || "(konu yok)"} — ${info.from}`;
  const html = layout(
    "Acil müşteri maili",
    `<p><b>${esc(info.from)}</b> · ${esc(categoryLabel(info.category, resolveTenantSettings(t.settings).categoryLabels))}</p>
<p>${esc(info.summary)}</p>
<p><a href="${esc(threadLink(info.threadId))}" style="display:inline-block;background:#111;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Konuşmayı aç</a></p>`,
  );
  await deliver(d, logId, to, subject, html, `${info.from}: ${info.summary}\n${threadLink(info.threadId)}`);
}

/* --------------------------------------------------------- yanıtsız uyarı */

/** Mesai içinde, eşiği yeni aşan konuşmalar için toplu uyarı (kişi başına bir mail). */
export async function sendUnansweredAlerts(d: NotifyDeps, now = new Date()) {
  const ts = await d.db.select().from(tenants).where(eq(tenants.isActive, true));
  for (const t of ts) {
    const s = resolveTenantSettings(t.settings);
    if (!s.unansweredAlerts || !inWorkHours(s.workHours, now)) continue;
    const list = await unansweredThreads(d.db, { tenantId: t.id, mailboxIds: null, thresholdHours: s.replyThresholdHours, limit: 100, now });
    // Son 7 günden eskileri tekrar tekrar bildirme (ilk yükleme)
    const fresh = list.filter((x) => x.lastMessageAt && now.getTime() - x.lastMessageAt.getTime() < (s.replyThresholdHours + 7 * 24) * 3_600_000);
    const newOnes: typeof fresh = [];
    for (const th of fresh) {
      const id = await claim(d.db, t.id, "unanswered", `${th.id}:${th.lastMessageAt!.toISOString()}`);
      if (id) {
        newOnes.push(th);
        await d.db.update(notificationLog).set({ status: "sent", error: "toplu uyarıya eklendi" }).where(eq(notificationLog.id, id));
      }
    }
    if (!newOnes.length) continue;

    const people = await tenantUsers(d.db, t.id, "alerts");
    // Alıcı başına: kendisine atananlar + (yöneticiyse) atanmamışlar; kutu erişimine göre süzülür
    for (const u of people) {
      if (u.role === "viewer") continue;
      const boxes = await visibleBoxes(d.db, t.id, u);
      const mine = newOnes.filter(
        (th) => (boxes === null || boxes.includes(th.mailboxId)) && (th.assignedTo === u.id || (!th.assignedTo && (u.role === "tenant_admin" || boxes !== null))),
      );
      if (!mine.length) continue;
      const logId = await claim(d.db, t.id, "unanswered_digest", `${u.id}:${now.toISOString().slice(0, 13)}`);
      if (!logId) continue;
      const rows = mine.map((th) => ({
        href: threadLink(th.id),
        text: `${th.contactName || th.companyName || th.participants[0] || "?"} — ${th.subject || "(konu yok)"}`,
        sub: `${categoryLabel(th.aiCategory, s.categoryLabels)} · ${Math.round((now.getTime() - th.lastMessageAt!.getTime()) / 3_600_000)} saattir yanıtsız${th.aiSummary ? ` · ${th.aiSummary}` : ""}`,
      }));
      const html = layout(`${mine.length} konuşma ${s.replyThresholdHours} saattir yanıtsız`, section("Yanıt bekleyenler", rows));
      await deliver(d, logId, [u], `${mine.length} müşteri maili ${s.replyThresholdHours} saattir yanıtsız`, html, rows.map((r) => `- ${r.text}\n  ${r.href}`).join("\n"));
    }
  }
}

/* ----------------------------------------------------------- sabah özeti */

/** Saat geldiyse (mesai günü) günlük özeti üretir ve gönderir. Gün başına bir kez. */
export async function runDigests(d: NotifyDeps, now = new Date(), opts: { force?: boolean; tenantId?: string } = {}) {
  const l = localNow(now);
  const ts = await d.db.select().from(tenants).where(and(eq(tenants.isActive, true), opts.tenantId ? eq(tenants.id, opts.tenantId) : undefined));
  for (const t of ts) {
    const s = resolveTenantSettings(t.settings);
    if (!opts.force && (!s.digest.enabled || l.hour < s.digest.hour || !s.workHours.days.includes(l.weekday))) continue;
    const exists = await d.db.query.dailySummaries.findFirst({ where: and(eq(dailySummaries.tenantId, t.id), eq(dailySummaries.day, l.day)), columns: { id: true } });
    if (exists && !opts.force) continue;
    try {
      await digestForTenant(d, t, l.day, now);
    } catch (err) {
      d.log(`[digest] ${t.slug}: ${(err as Error).message}`);
    }
  }
}

async function digestForTenant(d: NotifyDeps, t: typeof tenants.$inferSelect, day: string, now: Date) {
  const s = resolveTenantSettings(t.settings);
  const prev = await d.db.query.dailySummaries.findFirst({ where: eq(dailySummaries.tenantId, t.id), orderBy: desc(dailySummaries.createdAt), columns: { createdAt: true } });
  const minSince = new Date(now.getTime() - 72 * 3_600_000);
  const since = prev && prev.createdAt > minSince ? prev.createdAt : new Date(now.getTime() - 24 * 3_600_000);

  const rows = await d.db
    .select({
      category: aiResults.category,
      priority: aiResults.priority,
      summary: aiResults.summary,
      from: messages.fromName,
      addr: messages.fromAddress,
      subject: messages.subject,
      awaiting: threads.awaitingReply,
    })
    .from(messages)
    .innerJoin(threads, eq(threads.id, messages.threadId))
    .leftJoin(aiResults, eq(aiResults.messageId, messages.id))
    .where(and(eq(messages.tenantId, t.id), eq(messages.direction, "inbound"), sql`${messages.sentAt} >= ${since.toISOString()}::timestamptz`))
    .orderBy(desc(messages.sentAt))
    .limit(500);

  const byCategory: Record<string, number> = {};
  for (const r of rows) byCategory[r.category ?? "pending"] = (byCategory[r.category ?? "pending"] ?? 0) + 1;
  const quiet = new Set(["marketplace", "automated"]);
  const items: DigestItem[] = rows
    .filter((r) => r.category && !quiet.has(r.category))
    .map((r) => ({ category: r.category!, priority: r.priority ?? "normal", from: r.from || r.addr, subject: r.subject, summary: r.summary, awaitingReply: r.awaiting }));

  const [unanswered, urgent, quotes, overdue, follow, reviews] = await Promise.all([
    unansweredThreads(d.db, { tenantId: t.id, mailboxIds: null, thresholdHours: s.replyThresholdHours, limit: 15, now }),
    urgentThreads(d.db, { tenantId: t.id, mailboxIds: null, limit: 10 }),
    quoteThreadsSince(d.db, { tenantId: t.id, mailboxIds: null, since, limit: 15 }),
    overdueTasks(d.db, { tenantId: t.id, limit: 15, now }),
    followUpOpportunities(d.db, { tenantId: t.id, followUpDays: s.followUpDays, limit: 15, now }),
    pendingReviewCount(d.db, { tenantId: t.id, mailboxIds: null }),
  ]);
  const unansweredTotal = await countUnanswered(d.db, { tenantId: t.id, mailboxIds: null, thresholdHours: s.replyThresholdHours, now });

  const stats = {
    total: rows.length,
    filtered: rows.filter((r) => r.category && quiet.has(r.category)).length,
    urgent: urgent.length,
    unanswered: unansweredTotal,
    quotes: quotes.length,
    overdueTasks: overdue.length,
    followUps: follow.length,
    pendingReviews: reviews,
    ...Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [`cat_${k}`, v])),
  };

  let summary: string | null = null;
  let usage = { model: null as string | null, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  if (d.provider && items.length) {
    const b = await budgetState(d.db, t.id);
    if (!b.exceeded) {
      try {
        const r = await d.provider.summarizeDay({
          tenantName: t.name,
          day,
          stats,
          items,
          overdueTasks: overdue.map((x) => `${x.title}${x.assigneeName ? ` (${x.assigneeName})` : ""}`),
          followUps: follow.map((x) => `${x.title}${x.companyName ? ` — ${x.companyName}` : ""}`),
        });
        usage = { model: r.usage.model, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, costUsd: r.usage.costUsd };
        if (r.ok) summary = r.text;
      } catch (err) {
        d.log(`[digest] ${t.slug} AI özeti alınamadı: ${(err as Error).message}`);
      }
    }
  }

  await d.db
    .insert(dailySummaries)
    .values({ tenantId: t.id, day, summary, stats, model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: usage.costUsd.toFixed(6) })
    .onConflictDoUpdate({ target: [dailySummaries.tenantId, dailySummaries.day], set: { summary, stats, model: usage.model, createdAt: now } });

  // ---- Mailler: yöneticilere tam özet, satış/MH'ye kendi listeleri
  const people = (await tenantUsers(d.db, t.id, "digest")).filter((u) => u.role !== "viewer");
  const base = appUrl();
  const thRow = (th: (typeof unanswered)[number]) => ({
    href: threadLink(th.id),
    text: `${th.contactName || th.companyName || th.participants[0] || "?"} — ${th.subject || "(konu yok)"}`,
    sub: [categoryLabel(th.aiCategory, s.categoryLabels), th.assigneeName ? `Atanan: ${th.assigneeName}` : "Atanmamış", th.aiSummary].filter(Boolean).join(" · "),
  });

  for (const u of people) {
    const admin = u.role === "tenant_admin";
    const boxes = admin ? null : await visibleBoxes(d.db, t.id, u);
    const visible = <T extends { mailboxId: string }>(list: T[]) => (boxes === null ? list : list.filter((x) => boxes.includes(x.mailboxId)));
    const myUnanswered = admin ? unanswered : visible(unanswered).filter((x) => !x.assignedTo || x.assignedTo === u.id);
    const myUrgent = visible(urgent);
    const myQuotes = visible(quotes);
    const myOverdue = admin ? overdue : overdue.filter((x) => x.assignedTo === u.id);
    const myFollow = admin ? follow : await followUpOpportunities(d.db, { tenantId: t.id, followUpDays: s.followUpDays, ownerId: u.id, now });

    const nothing = !myUnanswered.length && !myUrgent.length && !myQuotes.length && !myOverdue.length && !myFollow.length;
    if (!admin && nothing) continue;
    const logId = await claim(d.db, t.id, "digest", `${day}:${u.id}`);
    if (!logId) continue;

    const head = admin
      ? `<p style="margin:0 0 4px;color:#555">${stats.total} mail · ${stats.filtered} otomatik ayıklandı · ${stats.pendingReviews} öneri onay bekliyor</p>${
          summary ? `<div style="background:#f7f7f7;border-radius:6px;padding:12px 14px;margin:12px 0;white-space:pre-line">${esc(summary)}</div>` : ""
        }`
      : `<p>Merhaba ${esc(u.name)}, bugün ilgilenmeniz gerekenler:</p>`;
    const html = layout(
      `Günaydın — ${t.name} için ${day} özeti`,
      head +
        section("Acil", myUrgent.map(thRow)) +
        section(`${s.replyThresholdHours} saattir yanıtsız`, myUnanswered.map(thRow)) +
        section("Yeni teklif istekleri", myQuotes.map(thRow)) +
        section("Takip edilmesi gereken teklifler", myFollow.map((f) => ({ href: f.threadId ? threadLink(f.threadId) : `${base}/firsatlar`, text: f.title, sub: [f.companyName, f.ownerName].filter(Boolean).join(" · ") }))) +
        section("Geciken görevler", myOverdue.map((x) => ({ href: `${base}/gorevler`, text: x.title, sub: x.assigneeName ?? "Atanmamış" }))) +
        `<p style="margin-top:20px"><a href="${esc(base)}/bugun" style="color:#0b57d0">Panelde Bugün ekranını aç →</a></p>`,
    );
    const text = [summary ?? "", `Acil: ${myUrgent.length}, yanıtsız: ${myUnanswered.length}, teklif: ${myQuotes.length}, takip: ${myFollow.length}, geciken görev: ${myOverdue.length}`, `${base}/bugun`].join("\n\n");
    await deliver(d, logId, [u], `Sabah özeti — ${day}`, html, text);
  }
  d.log(`[digest] ${t.slug} ${day}: ${stats.total} mail, özet ${summary ? "var" : "yok"}`);
}

