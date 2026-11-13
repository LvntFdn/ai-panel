"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, inputClass } from "@/components/ui/button";
import { deleteMailboxAction, setAccessAction, setPausedAction, syncNowAction, updatePasswordAction } from "./actions";

export type MailboxView = {
  id: string;
  email: string;
  displayName: string | null;
  host: string;
  status: "active" | "paused" | "error";
  errorKind: "auth" | "connection" | "other" | null;
  lastError: string | null;
  lastSynced: string; // göreli metin
  lastSyncedTitle: string;
  neverSynced: boolean;
  sentFolder: string | null;
  messageCount: number;
  threadCount: number;
  awaitingCount: number;
  accessUserIds: string[];
};

export type TenantUser = { id: string; name: string; email: string; roleLabel: string; isAdmin: boolean };

type Panel = "none" | "password" | "access" | "delete";

export function MailboxCard({ mb, users }: { mb: MailboxView; users: TenantUser[] }) {
  const [panel, setPanel] = useState<Panel>(mb.errorKind === "auth" ? "password" : "none");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ status: string; message?: string } | void>, okText?: string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (r && r.status === "error") setMsg({ tone: "err", text: r.message ?? "Hata" });
      else {
        if (okText) setMsg({ tone: "ok", text: okText });
        setPanel("none");
      }
    });

  const status =
    mb.status === "paused" ? (
      <Badge>Duraklatıldı</Badge>
    ) : mb.status === "error" ? (
      <Badge tone="danger">{mb.errorKind === "auth" ? "Şifre hatası" : "Hata"}</Badge>
    ) : mb.neverSynced ? (
      <Badge tone="info">İlk senkron sürüyor</Badge>
    ) : mb.lastError ? (
      <Badge tone="warning">Yeniden deneniyor</Badge>
    ) : (
      <Badge tone="success">Çalışıyor</Badge>
    );

  return (
    <div className="rounded-lg border p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-medium">{mb.displayName ? `${mb.displayName} · ${mb.email}` : mb.email}</h3>
            {status}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {mb.host} · Gönderilmişler: {mb.sentFolder ?? "kullanılmıyor"} ·{" "}
            <span title={mb.lastSyncedTitle}>Son senkron: {mb.lastSynced}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {mb.messageCount.toLocaleString("tr-TR")} mail · {mb.threadCount.toLocaleString("tr-TR")} konuşma ·{" "}
            {mb.awaitingCount.toLocaleString("tr-TR")} yanıt bekliyor
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mb.status !== "paused" && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => syncNowAction(mb.id), "Senkron kuyruğa alındı.")}>
              Şimdi senkronla
            </Button>
          )}
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setPausedAction(mb.id, mb.status !== "paused"))}>
            {mb.status === "paused" ? "Devam ettir" : "Duraklat"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPanel(panel === "password" ? "none" : "password")}>Parola</Button>
          <Button size="sm" variant="ghost" onClick={() => setPanel(panel === "access" ? "none" : "access")}>Erişim</Button>
          <Button size="sm" variant="ghost" onClick={() => setPanel(panel === "delete" ? "none" : "delete")}>Sil</Button>
        </div>
      </div>

      {mb.lastError && (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-300">
          {mb.lastError}
          {mb.errorKind === "auth" && " Hesabınız kilitlenmesin diye otomatik deneme durduruldu; parolayı güncelleyin."}
        </p>
      )}
      {msg && <p className={`mt-3 text-sm ${msg.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}>{msg.text}</p>}

      {panel === "password" && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => updatePasswordAction(mb.id, fd), "Parola doğrulandı ve kaydedildi.");
          }}
        >
          <label className="block min-w-64 flex-1 space-y-1 text-sm font-medium">
            <span>Yeni parola (kaydetmeden önce bağlantı denenir)</span>
            <input name="password" type="password" required autoComplete="new-password" className={inputClass} />
          </label>
          <Button type="submit" size="sm" disabled={pending}>{pending ? "Deneniyor…" : "Kaydet"}</Button>
        </form>
      )}

      {panel === "access" && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => setAccessAction(mb.id, fd), "Erişim güncellendi.");
          }}
        >
          <p className="text-sm text-muted-foreground">
            Bu kutunun maillerini kimler görebilir? Firma yöneticileri tüm kutuları her zaman görür.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {users.map((u) => (
              <label key={u.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="userIds"
                  value={u.id}
                  defaultChecked={u.isAdmin || mb.accessUserIds.includes(u.id)}
                  disabled={u.isAdmin}
                />
                <span>
                  {u.name} <span className="text-muted-foreground">· {u.roleLabel}</span>
                </span>
              </label>
            ))}
          </div>
          <Button type="submit" size="sm" disabled={pending}>Kaydet</Button>
        </form>
      )}

      {panel === "delete" && (
        <form
          className="mt-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => deleteMailboxAction(mb.id, fd));
          }}
        >
          <p className="text-sm text-destructive">
            Kutu ve panele alınmış tüm mailleri, konuşmaları kalıcı olarak silinir. Posta sunucunuzdaki maillere dokunulmaz.
            Onaylamak için <strong>{mb.email}</strong> yazın.
          </p>
          <div className="flex flex-wrap gap-2">
            <input name="confirm" className={`${inputClass} max-w-xs`} autoComplete="off" />
            <Button type="submit" size="sm" variant="danger" disabled={pending}>Kalıcı olarak sil</Button>
          </div>
        </form>
      )}
    </div>
  );
}
