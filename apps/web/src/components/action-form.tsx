"use client";

import { useActionState } from "react";
import { cn } from "@/lib/utils";

type State = { status: "idle" } | { status: "ok"; message?: string; secret?: string } | { status: "error"; message: string };

/**
 * useActionState sarmalayıcı: sunucu aksiyonunun sonucunu formun altında
 * gösterir. Aksiyon (prev, formData) => State imzasında olmalı.
 */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as State);
  return (
    <form action={formAction} className={cn("space-y-3", className)}>
      {children}
      {state.status === "error" && <p className="text-sm text-destructive">{state.message}</p>}
      {state.status === "ok" && state.message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</p>}
      {state.status === "ok" && state.secret && (
        <code className="block select-all rounded-md border bg-muted px-3 py-2 font-mono text-sm" aria-label="Parola">
          {state.secret}
        </code>
      )}
    </form>
  );
}

export function Field({ label, children, className, hint }: { label: string; children: React.ReactNode; className?: string; hint?: string }) {
  return (
    <label className={cn("block space-y-1 text-sm font-medium", className)}>
      <span>{label}</span>
      {children}
      {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}
