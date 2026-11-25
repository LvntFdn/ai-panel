"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { ReviewProposal } from "@ai-panel/ai/review";
import { Badge } from "@/components/ui/badge";
import { Button, inputClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { approveReviewAction, rejectReviewAction } from "./actions";

export type ReviewView = {
  id: string;
  kind: string;
  createdAt: string;
  threadId: string | null;
  subject: string | null;
  from: string;
  snippet: string | null;
  proposal: ReviewProposal;
  existing: { company: string | null; contact: string | null; opportunity: string | null };
  defaultAssignee: string | null;
  defaultDue: string;
};

type Opt = { value: string; label: string };

const REASON_LABELS: Record<string, string> = {
  low_confidence: "AI emin değil",
  classification_failed: "AI sınıflandıramadı",
  new_customer: "Yeni müşteri",
  opportunity: "Satış fırsatı",
  task: "Görev önerisi",
};

export function ReviewCard({
  r,
  categories,
  members,
  canOpportunity,
  canTask,
}: {
  r: ReviewView;
  categories: Opt[];
  members: Opt[];
  canOpportunity: boolean;
  canTask: boolean;
}) {
  const p = r.proposal;
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const newCompany = !!p.company && !p.company.existingId;
  const newContact = !!p.contact && !p.contact.existingId;
  const [mk, setMk] = useState({
    company: newCompany,
    contact: newContact,
    opportunity: !!p.opportunity && !p.opportunity.existingId && canOpportunity,
    link: !!p.opportunity?.existingId,
    task: !!p.task && canTask,
  });

  if (result?.ok) {
    return (
      <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        {r.subject || "(konu yok)"} — <span className="text-foreground">{result.text}</span>
      </div>
    );
  }

  const submit = (fn: typeof approveReviewAction, fd: FormData) =>
    start(async () => {
      const res = await fn(r.id, fd);
      setResult({ ok: res.status === "ok", text: res.message });
    });

  return (
    <form
      id={r.id}
      className="scroll-mt-20 space-y-4 rounded-lg border p-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(approveReviewAction, new FormData(e.currentTarget));
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {p.reasons.map((x) => (
              <Badge key={x} tone={x === "classification_failed" || x === "low_confidence" ? "warning" : x === "opportunity" ? "success" : "info"}>
                {REASON_LABELS[x] ?? x}
              </Badge>
            ))}
            {p.classification.confidence != null && <span className="text-xs text-muted-foreground">güven %{Math.round(p.classification.confidence * 100)}</span>}
          </div>
          <div className="mt-2 font-medium">
            {r.threadId ? (
              <Link href={`/gelen-kutusu/${r.threadId}`} className="hover:underline">
                {r.subject || "(konu yok)"}
              </Link>
            ) : (
              r.subject || "(konu yok)"
            )}
          </div>
          <div className="text-sm text-muted-foreground">{r.from}</div>
        </div>
        <time className="text-xs text-muted-foreground">{r.createdAt}</time>
      </div>

      <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{p.classification.summary || r.snippet || "—"}</p>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-xs font-medium sm:col-span-2">
          <span>Kategori</span>
          <select name="category" defaultValue={p.classification.category} className={inputClass}>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span>Öncelik</span>
          <select name="priority" defaultValue={p.classification.priority} className={inputClass}>
            <option value="low">Düşük</option>
            <option value="normal">Normal</option>
            <option value="urgent">Acil</option>
          </select>
        </label>
      </div>

      <div className="space-y-3">
        {p.company &&
          (newCompany ? (
            <Block checked={mk.company} onToggle={(v) => setMk({ ...mk, company: v })} name="company.create" title="Yeni firma oluştur">
              <div className="grid gap-2 sm:grid-cols-2">
                <input name="company.name" defaultValue={p.company.name ?? ""} placeholder="Firma adı" className={inputClass} />
                <input name="company.domain" defaultValue={p.company.domain ?? ""} placeholder="alanadi.com" className={inputClass} />
              </div>
            </Block>
          ) : (
            <p className="text-sm">
              Firma: <span className="font-medium">{r.existing.company ?? "kayıtlı"}</span> <span className="text-muted-foreground">(eşleşti)</span>
            </p>
          ))}
        {p.contact &&
          (newContact ? (
            <Block checked={mk.contact} onToggle={(v) => setMk({ ...mk, contact: v })} name="contact.create" title="Yeni kişi oluştur">
              <div className="grid gap-2 sm:grid-cols-3">
                <input name="contact.name" defaultValue={p.contact.name ?? ""} placeholder="Ad soyad" className={inputClass} />
                <input name="contact.email" defaultValue={p.contact.email} placeholder="E-posta" className={inputClass} />
                <input name="contact.phone" placeholder="Telefon (isteğe bağlı)" className={inputClass} />
              </div>
            </Block>
          ) : (
            <p className="text-sm">
              Kişi: <span className="font-medium">{r.existing.contact ?? p.contact.email}</span> <span className="text-muted-foreground">(kayıtlı)</span>
            </p>
          ))}
        {p.opportunity &&
          (p.opportunity.existingId ? (
            <Block checked={mk.link} onToggle={(v) => setMk({ ...mk, link: v })} name="opportunity.link" title={`Açık fırsata bağla: ${r.existing.opportunity ?? ""}`} />
          ) : canOpportunity ? (
            <Block checked={mk.opportunity} onToggle={(v) => setMk({ ...mk, opportunity: v })} name="opportunity.create" title="Satış fırsatı oluştur">
              <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
                <input name="opportunity.title" defaultValue={p.opportunity.title} className={inputClass} />
                <input name="opportunity.amount" placeholder="Tutar ₺ (isteğe bağlı)" inputMode="decimal" className={inputClass} />
              </div>
              {!!p.opportunity.products.length && (
                <p className="text-xs text-muted-foreground">
                  Ürünler:{" "}
                  {p.opportunity.products
                    .map((x) => [x.quantity && `${x.quantity} adet`, x.name, x.color, x.size].filter(Boolean).join(" "))
                    .join(" · ")}
                </p>
              )}
            </Block>
          ) : null)}
        {p.task && canTask && (
          <Block checked={mk.task} onToggle={(v) => setMk({ ...mk, task: v })} name="task.create" title="Görev oluştur">
            <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
              <input name="task.title" defaultValue={p.task.title} className={inputClass} />
              <input name="task.dueAt" type="date" defaultValue={r.defaultDue} className={inputClass} />
            </div>
          </Block>
        )}
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Konuşmayı ata:</span>
          <select name="assignee" defaultValue={r.defaultAssignee ?? ""} className={cn(inputClass, "w-auto py-1.5")}>
            <option value="">Değiştirme</option>
            {members.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {result && !result.ok && <p className="text-sm text-destructive">{result.text}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button type="submit" disabled={pending}>
          {pending ? "Kaydediliyor…" : "Onayla"}
        </Button>
        {rejecting ? (
          <>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Neden? (isteğe bağlı)" className={cn(inputClass, "w-56 py-1.5")} />
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={pending}
              onClick={() => {
                const fd = new FormData();
                fd.set("reason", reason);
                submit(rejectReviewAction, fd);
              }}
            >
              Reddet
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)}>
              Vazgeç
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setRejecting(true)}>
            Reddet…
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">Alanları değiştirip onaylarsanız "düzeltildi" olarak kaydedilir.</span>
      </div>
    </form>
  );
}

function Block({ checked, onToggle, name, title, children }: { checked: boolean; onToggle: (v: boolean) => void; name: string; title: string; children?: React.ReactNode }) {
  return (
    <div className={cn("rounded-md border p-3", !checked && "opacity-60")}>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name={name} checked={checked} onChange={(e) => onToggle(e.target.checked)} />
        {title}
      </label>
      {children && checked && <div className="mt-2 space-y-2">{children}</div>}
      {children && !checked && <div className="hidden">{children}</div>}
    </div>
  );
}
