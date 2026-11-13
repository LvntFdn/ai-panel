import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";
import { can, type Permission, type Role } from "./permissions";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  tenantId: string | null;
};

/** İstek başına bir kez okunur. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // headers() önce: sayfayı dinamik yapar, derleme sırasında DB'ye dokunulmaz
  const h = await headers();
  const session = await getAuth().api.getSession({ headers: h });
  if (!session) return null;
  const u = session.user;
  if (u.isActive === false) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    tenantId: u.tenantId ?? null,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/giris");
  return user;
}

/**
 * Firma ekranları için: kullanıcı ve tenant bağlamı. Her veri sorgusu
 * dönen tenantId ile süzülmelidir.
 */
export async function requireTenant(): Promise<CurrentUser & { tenantId: string }> {
  const user = await requireUser();
  if (!user.tenantId) redirect(user.role === "super_admin" ? "/yonetim" : "/giris");
  return user as CurrentUser & { tenantId: string };
}

export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.role, permission)) redirect("/yetkisiz");
  return user;
}
