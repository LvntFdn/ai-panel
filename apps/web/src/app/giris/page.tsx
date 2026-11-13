import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata = { title: "Giriş · AI Operasyon Paneli" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.tenantId ? "/bugun" : "/yonetim");

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-card p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">AI Operasyon Paneli</h1>
        <p className="mt-1 text-sm text-muted-foreground">Hesabınızla giriş yapın.</p>
        <LoginForm />
      </div>
    </div>
  );
}
