import Link from "next/link";
import { NAV } from "@/lib/nav";

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-60 shrink-0 border-r bg-muted/40 md:block">
        <div className="px-5 py-4 text-sm font-semibold">AI Operasyon Paneli</div>
        <nav className="flex flex-col gap-0.5 px-2">
          {NAV.map(({ slug, title, icon: Icon }) => (
            <Link
              key={slug}
              href={`/${slug}`}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <Icon className="size-4" />
              {title}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-6 md:p-8">{children}</main>
    </div>
  );
}
