import Link from "next/link";
import type { InsightThread } from "@ai-panel/db/insights";
import { CategoryBadge, PriorityBadge } from "@/components/ai-badges";
import { relativeTime } from "@/lib/format";

/** Bugün ekranı ve müşteri kartlarındaki kısa konuşma listesi. */
export function ThreadList({
  items,
  label,
  linkable,
  empty,
  now = new Date(),
}: {
  items: InsightThread[];
  label: (c: string | null | undefined) => string;
  linkable: boolean;
  empty: string;
  now?: Date;
}) {
  if (!items.length) return <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((t) => {
        const who = t.contactName || t.companyName || t.participants[0] || "—";
        const body = (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium">{who}</span>
              <PriorityBadge priority={t.aiPriority} />
              <CategoryBadge category={t.aiCategory} label={label(t.aiCategory)} />
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{relativeTime(t.lastMessageAt, now)}</span>
            </div>
            <div className="truncate text-sm">{t.subject || "(konu yok)"}</div>
            {t.aiSummary && <div className="line-clamp-2 text-xs text-muted-foreground">{t.aiSummary}</div>}
            <div className="text-xs text-muted-foreground">{t.assigneeName ? `Atanan: ${t.assigneeName}` : "Atanmamış"}</div>
          </>
        );
        return (
          <li key={t.id}>
            {linkable ? (
              <Link href={`/gelen-kutusu/${t.id}`} className="block space-y-0.5 px-4 py-3 hover:bg-accent/60">
                {body}
              </Link>
            ) : (
              <div className="space-y-0.5 px-4 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
