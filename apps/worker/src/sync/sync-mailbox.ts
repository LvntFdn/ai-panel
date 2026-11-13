import type { ImapFlow, FetchMessageObject } from "imapflow";
import { eq, mailboxes, type Db, type MailboxSyncState } from "@ai-panel/db";
import { decryptSecret } from "@ai-panel/db/secret";
import { createImapClient } from "@ai-panel/mail";
import { makeSnippet, normalizeMessageId, parseEmail, syntheticMessageId, type ParsedEmail } from "./parse";
import { storeMessage, type Direction, type MailboxRef } from "./store";

/** İlk yüklemede geriye kaç gün gidilir. */
export const INITIAL_DAYS = 30;
/** Bir çalıştırmada klasör başına en fazla bu kadar mail; kalanı sonraki turda. */
const MAX_PER_RUN = 2000;
const BATCH = 25;
/** Bundan büyük maillerin gövdesi indirilmez (ekler büyük olabilir). */
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

export type SyncStats = { folder: string; found: number; inserted: number; remaining: number }[];

type Log = (msg: string) => void;

function fromEnvelope(env: FetchMessageObject["envelope"], size: number, fallbackDate: Date): ParsedEmail {
  const addr = (list?: { address?: string; name?: string }[]) =>
    (list ?? []).filter((a) => a.address).map((a) => ({ address: a.address!.toLowerCase(), ...(a.name ? { name: a.name } : {}) }));
  const from = addr(env?.from)[0] ?? { address: "bilinmeyen@bilinmeyen" };
  const sentAt = env?.date ? new Date(env.date) : fallbackDate;
  const subject = env?.subject?.trim() || null;
  const text = `(Bu ileti ${(size / 1024 / 1024).toFixed(1)} MB; büyük olduğu için gövdesi alınmadı. Orijinali posta kutusunda.)`;
  return {
    messageId: normalizeMessageId(env?.messageId) ?? syntheticMessageId({ from: from.address, date: sentAt, subject, size }),
    inReplyTo: normalizeMessageId(env?.inReplyTo),
    references: [],
    from,
    to: addr(env?.to),
    cc: addr(env?.cc),
    subject,
    sentAt,
    text,
    snippet: makeSnippet(text),
    attachments: [],
    headers: {},
  };
}

async function syncFolder(
  client: ImapFlow,
  db: Db,
  mb: MailboxRef & { username: string },
  folder: string,
  isSent: boolean,
  prev: MailboxSyncState[string] | undefined,
  saveState: (s: MailboxSyncState[string]) => Promise<void>,
  log: Log,
) {
  const lock = await client.getMailboxLock(folder, { readOnly: true }); // EXAMINE: salt okuma
  try {
    const box = client.mailbox;
    if (!box) throw new Error(`Klasör açılamadı: ${folder}`);
    const uidValidity = String(box.uidValidity);
    const uidNext = box.uidNext ?? 1;

    let uids: number[];
    let lastUid: number;
    if (!prev || prev.uidValidity !== uidValidity) {
      if (prev) log(`${folder}: UIDVALIDITY değişti (${prev.uidValidity} → ${uidValidity}); son ${INITIAL_DAYS} gün yeniden taranıyor`);
      const since = new Date(Date.now() - INITIAL_DAYS * 86_400_000);
      uids = (await client.search({ since }, { uid: true })) || [];
      lastUid = 0;
    } else {
      lastUid = prev.lastUid;
      uids = uidNext <= lastUid + 1 ? [] : ((await client.search({ uid: `${lastUid + 1}:*` }, { uid: true })) || []).filter((u) => u > lastUid);
    }
    uids.sort((a, b) => a - b);
    const todo = uids.slice(0, MAX_PER_RUN);

    let inserted = 0;
    const own = new Set([mb.email.toLowerCase(), mb.username.toLowerCase()]);

    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const metas = new Map<number, { size: number; date: Date; envelope: ParsedEmail | null }>();
      for await (const m of client.fetch(batch.join(","), { uid: true, size: true, internalDate: true, envelope: true }, { uid: true })) {
        const date = m.internalDate ? new Date(m.internalDate) : new Date();
        const size = m.size ?? 0;
        metas.set(m.uid, { size, date, envelope: size > MAX_SOURCE_BYTES ? fromEnvelope(m.envelope, size, date) : null });
      }

      const parsedList: { uid: number; p: ParsedEmail }[] = [];
      for (const [uid, meta] of metas) if (meta.envelope) parsedList.push({ uid, p: meta.envelope });

      const small = batch.filter((u) => metas.has(u) && !metas.get(u)!.envelope);
      if (small.length) {
        for await (const m of client.fetch(small.join(","), { uid: true, source: true }, { uid: true })) {
          if (!m.source) continue;
          parsedList.push({ uid: m.uid, p: await parseEmail(m.source, metas.get(m.uid)?.date ?? new Date()) });
        }
      }

      parsedList.sort((a, b) => a.uid - b.uid);
      for (const { uid, p } of parsedList) {
        const direction: Direction = isSent || own.has(p.from.address) ? "outbound" : "inbound";
        if (await storeMessage(db, mb, folder, uid, p, direction)) inserted++;
      }

      lastUid = Math.max(lastUid, ...batch);
      await saveState({ uidValidity, lastUid });
    }

    // Hepsi işlendiyse klasörün sonuna kadar ilerle (30 günden eski mailler atlanır)
    if (todo.length === uids.length) {
      lastUid = Math.max(lastUid, uidNext - 1);
      await saveState({ uidValidity, lastUid });
    }

    return { folder, found: uids.length, inserted, remaining: uids.length - todo.length };
  } finally {
    lock.release();
  }
}

/** Bir posta kutusunu senkronlar. Hata fırlatırsa çağıran sınıflandırıp kaydeder. */
export async function syncMailbox(db: Db, mailboxId: string, log: Log): Promise<SyncStats | null> {
  const mb = await db.query.mailboxes.findFirst({ where: eq(mailboxes.id, mailboxId) });
  if (!mb || mb.status === "paused") return null;

  const client = createImapClient({
    host: mb.imapHost,
    port: mb.imapPort,
    secure: mb.imapSecure,
    username: mb.username,
    password: decryptSecret(mb.secretEnc),
  });
  client.on("error", (err: Error) => log(`IMAP bağlantı hatası: ${err.message}`));

  const state: MailboxSyncState = { ...mb.syncState };
  const ref = { id: mb.id, tenantId: mb.tenantId, email: mb.email, username: mb.username };
  const stats: SyncStats = [];

  await client.connect();
  try {
    const folders: [string, boolean][] = [[mb.inboxFolder, false]];
    if (mb.sentFolder && mb.sentFolder !== mb.inboxFolder) folders.push([mb.sentFolder, true]);
    for (const [folder, isSent] of folders) {
      stats.push(
        await syncFolder(client, db, ref, folder, isSent, state[folder], async (s) => {
          state[folder] = s;
          await db.update(mailboxes).set({ syncState: state }).where(eq(mailboxes.id, mb.id));
        }, log),
      );
    }
  } finally {
    await client.logout().catch(() => client.close());
  }

  await db
    .update(mailboxes)
    .set({ status: "active", lastError: null, errorKind: null, consecutiveFailures: 0, lastSyncedAt: new Date() })
    .where(eq(mailboxes.id, mb.id));
  return stats;
}
