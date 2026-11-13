import { SignOutButton } from "@/components/sign-out-button";
import { requirePermission } from "@/lib/session";

/** Yönetim paneli (süper admin). MVP ekranları: Firmalar, Posta kutuları, Kullanım ve maliyet, Sistem. */
export default async function AdminHome() {
  const user = await requirePermission("admin.access");

  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Yönetim paneli</h1>
      <p className="mt-2 text-muted-foreground">Hoş geldiniz, {user.name}.</p>
      <div className="mt-8 rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
        Firmalar, posta kutuları, kullanım ve maliyet, sistem ekranları burada olacak.
      </div>
      <SignOutButton className="mt-6" />
    </div>
  );
}
