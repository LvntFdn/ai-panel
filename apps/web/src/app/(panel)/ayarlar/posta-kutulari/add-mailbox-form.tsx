"use client";

import { useRef, useState, useTransition } from "react";
import { Button, inputClass } from "@/components/ui/button";
import { createMailboxAction, testConnectionAction, type TestState } from "./actions";

export function AddMailboxForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  // Bağlantı ayarı değişince eski test sonucu geçersiz olur
  const invalidate = () => {
    if (test.status !== "idle") setTest({ status: "idle" });
    setSaveError(null);
  };

  if (!open) {
    return (
      <div className="flex items-center gap-3">
        <Button onClick={() => { setOpen(true); setSaved(false); }}>+ Posta kutusu ekle</Button>
        {saved && <span className="text-sm text-emerald-700 dark:text-emerald-400">Kutu eklendi; ilk senkron başladı (son 30 gün).</span>}
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      className="space-y-4 rounded-lg border p-5"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          setSaveError(null);
          const r = await createMailboxAction(fd);
          if (r.status === "error") setSaveError(r.message);
          if (r.status === "ok") {
            formRef.current?.reset();
            setTest({ status: "idle" });
            setOpen(false);
            setSaved(true);
          }
        });
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Yeni posta kutusu</h2>
        <button type="button" className="text-sm text-muted-foreground hover:underline" onClick={() => setOpen(false)}>
          Vazgeç
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        Mailler sadece <strong>okunur</strong>; panel kutuya mail göndermez, silmez ya da okundu işaretlemez. cPanel kullanıyorsanız
        sunucu genellikle <code>mail.alanadiniz.com</code>, port <code>993</code> (SSL)&apos;dir.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="E-posta adresi">
          <input name="email" type="email" required className={inputClass} placeholder="satis@firmaniz.com" onChange={invalidate} />
        </Field>
        <Field label="Görünen ad (isteğe bağlı)">
          <input name="displayName" className={inputClass} placeholder="Satış" />
        </Field>
        <Field label="IMAP sunucusu">
          <input name="host" required className={inputClass} placeholder="mail.firmaniz.com" onChange={invalidate} />
        </Field>
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field label="Port">
            <input name="port" type="number" defaultValue={993} required className={inputClass} onChange={invalidate} />
          </Field>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input name="secure" type="checkbox" defaultChecked onChange={invalidate} /> SSL/TLS
          </label>
        </div>
        <Field label="Kullanıcı adı (boşsa e-posta adresi)">
          <input name="username" className={inputClass} autoComplete="off" onChange={invalidate} />
        </Field>
        <Field label="Parola">
          <input name="password" type="password" required className={inputClass} autoComplete="new-password" onChange={invalidate} />
        </Field>
      </div>

      {test.status === "ok" && (
        <div className="space-y-3 rounded-md bg-emerald-50 p-4 text-sm dark:bg-emerald-950/40">
          <p className="font-medium text-emerald-800 dark:text-emerald-300">
            ✓ Bağlantı başarılı. Gelen kutusunda {test.inboxCount.toLocaleString("tr-TR")} mail var.
          </p>
          <Field label="Gönderilmişler klasörü (yanıtlarınızı görmek için)">
            <select name="sentFolder" defaultValue={test.sent ?? ""} className={inputClass}>
              <option value="">— Kullanma —</option>
              {test.folders.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path}
                  {f.specialUse === "\\Sent" ? " (gönderilmiş)" : ""}
                </option>
              ))}
            </select>
          </Field>
          {!test.sent && (
            <p className="text-amber-700 dark:text-amber-400">Gönderilmişler klasörü otomatik bulunamadı; listeden seçin.</p>
          )}
        </div>
      )}
      {test.status === "error" && <p role="alert" className="text-sm text-destructive">{test.message}</p>}
      {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}

      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            const fd = new FormData(formRef.current!);
            start(async () => setTest(await testConnectionAction(fd)));
          }}
        >
          {pending && test.status !== "ok" ? "Deneniyor…" : "Bağlantıyı test et"}
        </Button>
        <Button type="submit" disabled={pending || test.status !== "ok"}>
          {pending && test.status === "ok" ? "Kaydediliyor…" : "Kaydet ve senkronu başlat"}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      {children}
    </label>
  );
}
