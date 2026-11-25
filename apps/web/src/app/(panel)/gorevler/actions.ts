"use server";

import { revalidatePath } from "next/cache";
import { and, eq, tasks } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fromInputDate } from "@/lib/format";
import { isUuid, optStr, str } from "@/lib/ids";
import { validMember } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";

export type FormResult = { status: "idle" } | { status: "ok"; message?: string } | { status: "error"; message: string };

async function editor() {
  await requirePermission("tasks.edit");
  return requireTenant();
}

function refresh() {
  revalidatePath("/gorevler");
  revalidatePath("/bugun");
}

export async function createTaskAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  const title = str(fd, "title").slice(0, 200);
  if (!title) return { status: "error", message: "Başlık gerekli." };
  const [t] = await db()
    .insert(tasks)
    .values({
      tenantId: user.tenantId,
      title,
      description: optStr(fd, "description", 2000),
      dueAt: fromInputDate(str(fd, "dueAt")),
      assignedTo: (await validMember(user.tenantId, str(fd, "assignedTo") || null)) ?? user.id,
      createdBy: user.id,
      source: "manual",
    })
    .returning({ id: tasks.id });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "task.create", entityType: "task", entityId: t!.id });
  refresh();
  return { status: "ok", message: "Görev eklendi." };
}

export async function setTaskStatusAction(id: string, status: "open" | "done" | "cancelled") {
  const user = await editor();
  if (!isUuid(id)) return;
  await db()
    .update(tasks)
    .set({ status, completedAt: status === "done" ? new Date() : null })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, user.tenantId)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: `task.${status}`, entityType: "task", entityId: id });
  refresh();
}

export async function updateTaskAction(id: string, fd: FormData) {
  const user = await editor();
  if (!isUuid(id)) return;
  const title = str(fd, "title").slice(0, 200);
  await db()
    .update(tasks)
    .set({
      ...(title ? { title } : {}),
      dueAt: fromInputDate(str(fd, "dueAt")),
      assignedTo: await validMember(user.tenantId, str(fd, "assignedTo") || null),
    })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, user.tenantId)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "task.update", entityType: "task", entityId: id });
  refresh();
}
