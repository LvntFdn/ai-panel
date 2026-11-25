"use client";

import { useState, useTransition } from "react";
import { Button, inputClass } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ChangePasswordForm() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const next = String(fd.get("new"));
        if (next.length < 10) return setMsg({ ok: false, text: "Yeni parola en az 10 karakter olmalı." });
        if (next !== String(fd.get("repeat"))) return setMsg({ ok: false, text: "Yeni parolalar aynı değil." });
        start(async () => {
          const { error } = await authClient.changePassword({ currentPassword: String(fd.get("current")), newPassword: next, revokeOtherSessions: true });
          if (error) setMsg({ ok: false, text: error.status === 400 || error.status === 401 ? "Mevcut parola hatalı." : "Parola değiştirilemedi." });
          else {
            form.reset();
            setMsg({ ok: true, text: "Parola değişti. Diğer cihazlardaki oturumlar kapatıldı." });
          }
        });
      }}
    >
      <label className="block space-y-1 text-sm font-medium">
        <span>Mevcut parola</span>
        <input name="current" type="password" autoComplete="current-password" required className={inputClass} />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>Yeni parola (en az 10 karakter)</span>
        <input name="new" type="password" autoComplete="new-password" required className={inputClass} />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>Yeni parola (tekrar)</span>
        <input name="repeat" type="password" autoComplete="new-password" required className={inputClass} />
      </label>
      {msg && <p className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Değiştiriliyor…" : "Parolayı değiştir"}
      </Button>
    </form>
  );
}
