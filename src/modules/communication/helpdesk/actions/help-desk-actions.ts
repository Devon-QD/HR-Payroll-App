"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getDeskViewer, getTicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import {
  DESK_CATEGORIES,
  DESK_SETTINGS_PERMISSION,
  parseDesk,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  HELPDESK_SETTING_CODE,
  parseHelpDeskSettings,
  parsePriority,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import {
  addMessage,
  assignTicket,
  confirmTicket,
  createTicket,
  type DeskActor,
  deleteTicket,
  deleteTicketAsDesk,
  withdrawTicket,
  markTicketRead,
  reopenTicket,
  resolveTicket,
  setTicketPriority,
} from "@/src/modules/communication/helpdesk/services/help-desk-service";

export type DeskFormState = {
  status: "idle" | "error" | "success";
  message: string;
  id?: string;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function deskActor(): Promise<{ ok: true; actor: DeskActor } | { ok: false; message: string }> {
  const capabilities = await requireActor();
  if (!capabilities.ok) return { ok: false, message: capabilities.message };
  const user = await requireCurrentUser();
  // Board members are payroll-only: no help-desk rights of any kind.
  const isBoard = user.employee?.workforceCategory === "BOARD";
  return {
    ok: true,
    actor: {
      userId: user.id,
      organizationId: user.organizationId,
      employeeId: user.employeeId,
      permissions: isBoard ? [] : capabilities.actor.permissions,
      audit: await getAuditRequestMetadata(),
    },
  };
}

function revalidateTicket(_id?: string) {
  revalidatePath("/messages", "layout");
  revalidatePath("/notifications");
}

export async function createHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const desk = parseDesk(text(formData, "desk"));
  if (!desk) return { status: "error", message: "Choose who to contact." };
  const handler = text(formData, "handlerUserId").trim();
  const result = await createTicket(auth.actor, {
    desk,
    category: text(formData, "category"),
    subject: text(formData, "subject"),
    body: text(formData, "body"),
    handlerUserId: handler || null,
  });
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(result.data.id);
  return { status: "success", message: `Sent. Your reference is ${result.data.number}.`, id: result.data.id };
}

/** Requester reply (Messages → the request). */
export async function replyAsRequester(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await addMessage(auth.actor, id, { as: "requester", body: text(formData, "body") });
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Reply sent.", id };
}

/** Desk reply or internal note (Messages → the request). */
export async function replyAsDesk(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const mode = text(formData, "mode");
  const body = text(formData, "body");
  const result =
    mode === "note"
      ? await addMessage(auth.actor, id, { as: "desk", kind: "NOTE", body })
      : await addMessage(auth.actor, id, { as: "desk", kind: "REPLY", body, waitOnStaff: formData.get("waitOnStaff") === "on" });
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: mode === "note" ? "Internal note added (HR only)." : "Reply sent.", id };
}

export async function assignHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const assignee = text(formData, "assigneeUserId").trim();
  const result = await assignTicket(auth.actor, id, assignee || null);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return {
    status: "success",
    message: result.data.delegatedFrom ? "Assigned to their delegate (workflow delegation)." : result.data.assigneeUserId ? "Assigned." : "Returned to the desk.",
    id,
  };
}

export async function setHelpRequestPriority(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const priority = parsePriority(text(formData, "priority"));
  if (!priority) return { status: "error", message: "Choose a priority." };
  const result = await setTicketPriority(auth.actor, id, priority);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Priority updated.", id };
}

export async function resolveHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await resolveTicket(auth.actor, id, text(formData, "comment").trim() || null);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Marked resolved. The requester is asked to confirm.", id };
}

export async function confirmHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await confirmTicket(auth.actor, id);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Thanks — the request is closed.", id };
}

export async function reopenHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await reopenTicket(auth.actor, id, text(formData, "body"));
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Reopened. The desk will pick it up again.", id };
}

/** Requester: delete a request nobody on the desk has replied to or acted on. */
export async function deleteHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await deleteTicket(auth.actor, id);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  // From the ticket page (which no longer exists): go back to My requests on
  // the server; a client-side redirect would never run, because the page
  // re-renders as "not found" and unmounts the button first.
  if (text(formData, "returnTo") === "/messages") redirect(`/messages?deleted=${encodeURIComponent(result.data.number)}`);
  return { status: "success", message: `Request ${result.data.number} deleted.`, id };
}

/** Desk: delete a request made in error or for testing (reason required, kept for audit). */
export async function deleteHelpRequestAsDesk(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await deleteTicketAsDesk(auth.actor, id, text(formData, "reason"));
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  redirect(`/messages?deleted=${encodeURIComponent(result.data.number)}`);
}

/** Requester: withdraw a request the desk has worked on (closes it, thread kept). */
export async function withdrawHelpRequest(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await deskActor();
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "ticketId");
  const result = await withdrawTicket(auth.actor, id, text(formData, "reason").trim() || null);
  if (!result.ok) return { status: "error", message: result.error };
  revalidateTicket(id);
  return { status: "success", message: "Request withdrawn. The desk has been told it is no longer needed.", id };
}

/** Opening a ticket marks it read for the viewer (only if they may see it). */
export async function markHelpRequestRead(ticketId: string): Promise<void> {
  const auth = await deskActor();
  if (!auth.ok) return;
  const detail = await getTicketDetail(await getDeskViewer(), ticketId);
  if (!detail) return;
  await markTicketRead(auth.actor.userId, ticketId);
}

/** Settings → Help desk (desk.settings). */
export async function saveHelpDeskSettings(_prev: DeskFormState, formData: FormData): Promise<DeskFormState> {
  const auth = await requireActor(DESK_SETTINGS_PERMISSION);
  if (!auth.ok) return { status: "error", message: auth.message };
  const user = await requireCurrentUser();

  const targets: Record<string, { firstReplyDays: number; resolutionDays: number }> = {};
  for (const category of DESK_CATEGORIES) {
    const first = Number(formData.get(`first.${category.code}`));
    const resolution = Number(formData.get(`resolution.${category.code}`));
    if (!Number.isInteger(first) || !Number.isInteger(resolution) || first < 1 || resolution < 1 || first > 60 || resolution > 60) {
      return { status: "error", message: `${category.label}: targets must be whole working days between 1 and 60.` };
    }
    if (resolution < first) return { status: "error", message: `${category.label}: the resolution target cannot be shorter than the first reply.` };
    if (first !== category.firstReplyDays || resolution !== category.resolutionDays) {
      targets[category.code] = { firstReplyDays: first, resolutionDays: resolution };
    }
  }
  const autoCloseDays = Number(formData.get("autoCloseDays"));
  if (!Number.isInteger(autoCloseDays) || autoCloseDays < 1 || autoCloseDays > 30) {
    return { status: "error", message: "Auto-close must be between 1 and 30 days." };
  }
  const lead = text(formData, "confidentialLead").trim();
  const backup = text(formData, "confidentialBackup").trim();
  if (backup && !lead) return { status: "error", message: "Name a confidential lead before a backup." };
  const handlers = [lead, backup].filter(Boolean);
  if (handlers.length === 2 && handlers[0] === handlers[1]) {
    return { status: "error", message: "Choose two different people as lead and backup." };
  }
  const value = parseHelpDeskSettings({ autoCloseDays, targets, confidentialHandlerUserIds: handlers });

  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: HELPDESK_SETTING_CODE } },
    });
    if (before) {
      await tx.domainSetting.update({ where: { id: before.id }, data: { value, version: { increment: 1 } } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: user.organizationId,
          settingCode: HELPDESK_SETTING_CODE,
          moduleKey: "helpdesk",
          name: "Help desk",
          description: "Response-time targets per category (working days), auto-close after resolution, confidential handlers.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata()),
      userId: user.id,
      organizationId: user.organizationId,
      moduleKey: "helpdesk",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: HELPDESK_SETTING_CODE,
      description: "Help desk settings changed",
      oldValues: before ? (before.value as object) : null,
      newValues: value,
    });
  });
  revalidatePath("/settings/help-desk");
  revalidatePath("/messages", "layout");
  return { status: "success", message: "Help desk settings saved. New targets apply to new requests." };
}
