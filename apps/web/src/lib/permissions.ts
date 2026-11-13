import { userRole } from "@ai-panel/db/schema";

export type Role = (typeof userRole.enumValues)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Süper admin",
  tenant_admin: "Firma yöneticisi",
  sales: "Satış",
  support: "Müşteri hizmetleri",
  viewer: "Görüntüleyici",
};

/**
 * Yetki matrisi. Mail görünürlüğü ayrıca kutu erişimiyle (mailbox_access)
 * sınırlanır; buradaki izinler ekran/aksiyon düzeyindedir.
 */
const MATRIX = {
  "today.view": ["tenant_admin", "sales", "support", "viewer"],
  "inbox.view": ["tenant_admin", "sales", "support"],
  "review.act": ["tenant_admin", "sales", "support"],
  "customers.view": ["tenant_admin", "sales", "support"],
  "customers.edit": ["tenant_admin", "sales", "support"],
  "opportunities.view": ["tenant_admin", "sales", "support"],
  "opportunities.edit": ["tenant_admin", "sales"],
  "tasks.view": ["tenant_admin", "sales", "support"],
  "tasks.edit": ["tenant_admin", "sales", "support"],
  "reports.view": ["tenant_admin", "viewer"],
  "settings.manage": ["tenant_admin"],
  "admin.access": ["super_admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof MATRIX;

export function can(role: Role | string | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (MATRIX[permission] as readonly string[]).includes(role);
}
