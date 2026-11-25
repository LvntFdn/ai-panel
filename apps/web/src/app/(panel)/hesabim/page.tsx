import { eq, users } from "@ai-panel/db";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { db } from "@/lib/db";
import { ROLE_LABELS } from "@/lib/permissions";
import { requireTenant } from "@/lib/session";
import { saveMyPrefsAction } from "../ayarlar/actions";
import { ChangePasswordForm } from "./change-password";

export const metadata = { title: "Hesabım · AI Operasyon Paneli" };

export default async function AccountPage() {
  const user = await requireTenant();
  const me = await db().query.users.findFirst({ where: eq(users.id, user.id) });

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Hesabım" description={`${user.name} · ${user.email} · ${ROLE_LABELS[user.role]}`} />
      <Section title="Bildirimler">
        <ActionForm action={saveMyPrefsAction} className="rounded-lg border p-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="receiveDigest" defaultChecked={me?.receiveDigest ?? true} /> Sabah özet maili
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="receiveAlerts" defaultChecked={me?.receiveAlerts ?? true} /> Acil ve yanıtsız mail uyarıları
          </label>
          <SubmitButton size="sm">Kaydet</SubmitButton>
        </ActionForm>
      </Section>
      <Section title="Parola değiştir">
        <ChangePasswordForm />
      </Section>
    </div>
  );
}
