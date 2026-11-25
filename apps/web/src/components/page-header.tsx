import Link from "next/link";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  back,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="text-sm text-muted-foreground hover:underline">
            ← {back.label}
          </Link>
        )}
        <h1 className={cn("text-2xl font-semibold tracking-tight", back && "mt-2")}>{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Empty({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground", className)}>{children}</div>;
}

export function Section({ title, action, children, className }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, href, tone }: { label: string; value: React.ReactNode; href?: string; tone?: "danger" | "warning" | "default" }) {
  const inner = (
    <>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "danger" && "text-red-600 dark:text-red-400", tone === "warning" && "text-amber-600 dark:text-amber-400")}>{value}</div>
    </>
  );
  return href ? (
    <Link href={href} className="rounded-lg border p-4 hover:bg-accent">
      {inner}
    </Link>
  ) : (
    <div className="rounded-lg border p-4">{inner}</div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warning" | "danger" | "success"; children: React.ReactNode }) {
  const cls = {
    info: "bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200",
    warning: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
    danger: "bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200",
    success: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  }[tone];
  return <div className={cn("rounded-md px-3 py-2 text-sm", cls)}>{children}</div>;
}
