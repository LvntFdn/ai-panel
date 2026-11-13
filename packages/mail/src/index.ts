import { ImapFlow } from "imapflow";

export type ImapConfig = {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
};

export type FolderInfo = { path: string; name: string; specialUse: string | null };

export type ErrorKind = "auth" | "connection" | "other";

export type TestResult =
  | { ok: true; folders: FolderInfo[]; inbox: string; sent: string | null; inboxCount: number }
  | { ok: false; kind: ErrorKind; error: string };

export function createImapClient(cfg: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.username, pass: cfg.password },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 120_000,
    // Senkron kısa ömürlü bağlantılarla yapılır; IDLE gerekmez.
    disableAutoIdle: true,
  });
}

const SENT_NAMES = /^(inbox[./])?(sent|sent items|sent messages|sent mail|gönderilmiş|gönderilmiş öğeler|gönderilenler|gonderilmis|gonderilenler|giden|giden kutusu)$/i;

/** \Sent özel klasörü yoksa yaygın adlara bakar (cPanel: INBOX.Sent). */
export function detectSentFolder(folders: FolderInfo[]): string | null {
  const bySpecial = folders.find((f) => f.specialUse === "\\Sent");
  if (bySpecial) return bySpecial.path;
  const byName = folders.find((f) => SENT_NAMES.test(f.path) || SENT_NAMES.test(f.name));
  return byName?.path ?? null;
}

/** IMAP hatasını kullanıcıya gösterilecek Türkçe mesaja ve türe çevirir. */
export function describeImapError(err: unknown): { kind: ErrorKind; error: string } {
  const e = err as { code?: string; authenticationFailed?: boolean; responseText?: string; message?: string };
  const text = `${e?.code ?? ""} ${e?.responseText ?? ""} ${e?.message ?? ""}`;
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|authentication failed|invalid credentials|LOGIN failed/i.test(text)) {
    return { kind: "auth", error: "Kullanıcı adı ya da şifre hatalı (sunucu girişi reddetti)." };
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return { kind: "connection", error: "Sunucu adı bulunamadı. IMAP sunucusunu kontrol edin." };
  if (/ECONNREFUSED/.test(text)) return { kind: "connection", error: "Sunucu bağlantıyı reddetti. Port numarasını kontrol edin." };
  if (/ETIMEDOUT|timeout|ECONNRESET/i.test(text)) return { kind: "connection", error: "Sunucu zamanında yanıt vermedi. Sunucu adı, port ve güvenlik ayarını kontrol edin." };
  if (/certificate|self[- ]signed|SSL|TLS|wrong version number/i.test(text)) {
    return { kind: "connection", error: "Güvenli bağlantı kurulamadı. SSL/TLS ayarını ve portu (993 = SSL, 143 = STARTTLS) kontrol edin." };
  }
  return { kind: "other", error: `Bağlantı hatası: ${(e?.responseText || e?.message || String(err)).slice(0, 200)}` };
}

export async function listFolders(client: ImapFlow): Promise<FolderInfo[]> {
  const list = await client.list();
  return list
    .filter((f) => !f.flags?.has("\\Noselect"))
    .map((f) => ({ path: f.path, name: f.name, specialUse: f.specialUse ?? null }));
}

/** Bağlanır, klasörleri listeler, INBOX'ı salt okunur açar ve çıkar. */
export async function testImapConnection(cfg: ImapConfig): Promise<TestResult> {
  const client = createImapClient(cfg);
  client.on("error", () => {}); // bağlantı hataları connect() içinde ele alınır
  try {
    await client.connect();
    const folders = await listFolders(client);
    const inbox = folders.find((f) => f.path.toUpperCase() === "INBOX")?.path ?? "INBOX";
    const status = await client.status(inbox, { messages: true });
    const inboxCount = status ? (status.messages ?? 0) : 0;
    return { ok: true, folders, inbox, sent: detectSentFolder(folders), inboxCount };
  } catch (err) {
    return { ok: false, ...describeImapError(err) };
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** Web ve worker'ın paylaştığı kuyruk adları. */
export const MAIL_QUEUE = "mail-sync";
export const JOB_SYNC_ALL = "sync-all";
export const JOB_SYNC_MAILBOX = "sync-mailbox";
export type SyncMailboxJob = { mailboxId: string; reason: "schedule" | "manual" | "created" };
