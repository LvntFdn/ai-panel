import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-xl font-semibold">Bu sayfaya erişim yetkiniz yok</h1>
      <p className="text-sm text-muted-foreground">Erişim gerekiyorsa firma yöneticinizle görüşün.</p>
      <Link href="/" className="text-sm underline underline-offset-4">
        Ana sayfaya dön
      </Link>
    </div>
  );
}
