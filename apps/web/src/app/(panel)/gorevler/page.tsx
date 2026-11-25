import Link from "next/link";
import { and, asc, companies, desc, eq, opportunities, sql, tasks, threads, users } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { Empty, PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { dayDate, inputDate, relativeTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { tenantMembers } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { cn } from "@/lib/utils";
import { createTaskAction, setTaskStatusAction, updateTaskAction } from "./actions";

export const metadata = { title: "Görevler · AI Operasyon Paneli" };

const TABS = [
  { key: undefined, label: "Bana atanan" },
  { key: "tumu", label: "Tüm açık" },
  { key: "geciken", label: "Geciken" },
  { key: "tamamlanan", label: "Tamamlanan" },
] as const;

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requirePermission("tasks.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const t = user.tenantId;
  const now = new Date();
  const tab = TABS.find((x) => x.key === sp.durum)?.key;
  const editable = can(user.role, "tasks.edit");

  const rows = await db()
    .select({
      k: tasks,
      assignee: users.name,
      threadSubject: threads.subject,
      oppTitle: opportunities.title,
      company: companies.name,
    })
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assignedTo))
    .leftJoin(threads, eq(threads.id, tasks.threadId))
    .leftJoin(opportunities, eq(opportunities.id, tasks.opportunityId))
    .leftJoin(companies, eq(companies.id, tasks.companyId))
    .where(
      and(
        eq(tasks.tenantId, t),
        tab === "tamamlanan" ? eq(tasks.status, "done") : eq(tasks.status, "open"),
        tab === undefined ? eq(tasks.assignedTo, user.id) : undefined,
        tab === "geciken" ? sql`${tasks.dueAt} < ${now.toISOString()}::timestamptz` : undefined,
      ),
    )
    .orderBy(tab === "tamamlanan" ? desc(tasks.completedAt) : sql`${tasks.dueAt} asc nulls last`, asc(tasks.createdAt))
    .limit(300);
  const members = editable ? await tenantMembers(t) : [];

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Görevler" description={`${rows.length} görev`}>
        <div className="flex flex-wrap gap-1 text-sm">
          {TABS.map((x) => (
            <Link
              key={x.label}
              href={x.key ? `/gorevler?durum=${x.key}` : "/gorevler"}
              className={cn("rounded-md px-3 py-1.5", tab === x.key ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}
            >
              {x.label}
            </Link>
          ))}
        </div>
      </PageHeader>

      {editable && (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">+ Görev ekle</summary>
          <ActionForm action={createTaskAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px_200px]">
            <Field label="Görev">
              <input name="title" required className={inputClass} />
            </Field>
            <Field label="Son tarih">
              <input name="dueAt" type="date" defaultValue={inputDate(new Date(Date.now() + 86_400_000))} className={inputClass} />
            </Field>
            <Field label="Atanan">
              <select name="assignedTo" defaultValue={user.id} className={inputClass}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Açıklama" className="sm:col-span-3">
              <input name="description" className={inputClass} />
            </Field>
            <div>
              <SubmitButton>Ekle</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}

      {rows.length ? (
        <ul className="divide-y rounded-lg border">
          {rows.map(({ k, assignee, threadSubject, oppTitle, company }) => {
            const overdue = k.status === "open" && k.dueAt && k.dueAt < now;
            return (
              <li key={k.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                {editable && (
                  <form action={setTaskStatusAction.bind(null, k.id, k.status === "done" ? "open" : "done")}>
                    <button
                      type="submit"
                      aria-label={k.status === "done" ? "Yeniden aç" : "Tamamla"}
                      className={cn("mt-0.5 size-5 rounded border text-xs leading-none", k.status === "done" ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
                    >
                      {k.status === "done" ? "✓" : ""}
                    </button>
                  </form>
                )}
                <div className="min-w-0 flex-1">
                  <div className={cn("text-sm font-medium", k.status === "done" && "text-muted-foreground line-through")}>{k.title}</div>
                  {k.description && <div className="text-xs text-muted-foreground">{k.description}</div>}
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {threadSubject && k.threadId && (
                      <Link href={`/gelen-kutusu/${k.threadId}`} className="hover:underline">
                        ✉️ {threadSubject}
                      </Link>
                    )}
                    {oppTitle && k.opportunityId && (
                      <Link href={`/firsatlar/${k.opportunityId}`} className="hover:underline">
                        💼 {oppTitle}
                      </Link>
                    )}
                    {company && k.companyId && (
                      <Link href={`/musteriler/${k.companyId}`} className="hover:underline">
                        🏢 {company}
                      </Link>
                    )}
                    {k.source === "ai" && <Badge>AI</Badge>}
                  </div>
                </div>
                <div className="text-right text-xs">
                  {k.status === "done" ? (
                    <span className="text-muted-foreground">{relativeTime(k.completedAt, now)} tamamlandı</span>
                  ) : (
                    <span className={cn(overdue ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground")}>{k.dueAt ? `${dayDate(k.dueAt)}${overdue ? " · gecikti" : ""}` : "Tarihsiz"}</span>
                  )}
                  <div className="text-muted-foreground">{assignee ?? "Atanmamış"}</div>
                  {editable && k.status === "open" && (
                    <details className="mt-1 text-left">
                      <summary className="cursor-pointer text-muted-foreground">Düzenle</summary>
                      <form action={updateTaskAction.bind(null, k.id)} className="mt-2 w-64 space-y-2">
                        <input name="title" defaultValue={k.title} className={inputClass} />
                        <input name="dueAt" type="date" defaultValue={inputDate(k.dueAt)} className={inputClass} />
                        <select name="assignedTo" defaultValue={k.assignedTo ?? ""} className={inputClass}>
                          <option value="">Atanmamış</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-2">
                          <SubmitButton size="sm">Kaydet</SubmitButton>
                          <button formAction={setTaskStatusAction.bind(null, k.id, "cancelled")} className="text-xs text-muted-foreground hover:underline">
                            İptal et
                          </button>
                        </div>
                      </form>
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>{tab === undefined ? "Size atanmış açık görev yok." : "Bu listede görev yok."}</Empty>
      )}
    </div>
  );
}
