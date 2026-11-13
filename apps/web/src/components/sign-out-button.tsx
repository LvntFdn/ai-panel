"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      className={cn("text-xs text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50", className)}
      onClick={() =>
        start(async () => {
          await authClient.signOut();
          router.replace("/giris");
          router.refresh();
        })
      }
    >
      {pending ? "Çıkılıyor…" : "Çıkış yap"}
    </button>
  );
}
