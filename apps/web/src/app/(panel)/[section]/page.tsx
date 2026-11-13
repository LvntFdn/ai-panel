import { notFound, redirect } from "next/navigation";
import { NAV } from "@/lib/nav";
import { can } from "@/lib/permissions";
import { requireTenant } from "@/lib/session";

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const item = NAV.find((n) => n.slug === section);
  if (!item) notFound();

  const user = await requireTenant();
  if (!can(user.role, item.permission)) redirect("/yetkisiz");

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">{item.title}</h1>
      <p className="mt-2 text-muted-foreground">{item.description}</p>
      <div className="mt-8 rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
        Bu ekran Faz 4'te yapılacak.
      </div>
    </div>
  );
}
