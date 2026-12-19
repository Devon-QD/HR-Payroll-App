"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  NumberingError,
  coerceFyFormat,
  coerceResetPolicy,
  coerceScope,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import {
  checkDraftForPublish,
  createOfficialSequence,
  discardDraft,
  publishDraft,
  saveDraftVersion,
  setNextNumber,
  setSequenceActive,
  type PublishCheck,
} from "@/src/modules/numbering/services/numbering-admin-service";
import { getRegistryViewer, zonedDayStartUtcSafe } from "@/src/modules/numbering/actions/numbering-actor";

export type NumberingState = {
  status: "idle" | "success" | "error";
  message: string;
  sequenceId?: string;
  check?: PublishCheck;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function int(formData: FormData, key: string, fallback: number): number {
  const parsed = Number.parseInt(text(formData, key), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function configFrom(formData: FormData): SchemeConfig {
  return {
    pattern: text(formData, "pattern"),
    prefix: text(formData, "prefix") || null,
    orgCode: text(formData, "orgCode") || null,
    suffix: text(formData, "suffix") || null,
    padding: int(formData, "padding", 3),
    resetPolicy: coerceResetPolicy(text(formData, "resetPolicy")),
    fyStartMonth: int(formData, "fyStartMonth", 1),
    fyStartDay: int(formData, "fyStartDay", 1),
    fyFormat: coerceFyFormat(text(formData, "fyFormat")),
    scope: coerceScope(text(formData, "scope")),
    startValue: int(formData, "startValue", 1),
  };
}

async function actor() {
  const viewer = await getRegistryViewer();
  if (!viewer?.canManageNumbering) return null;
  return { userId: viewer.userId, organizationId: viewer.organizationId, timeZone: viewer.timeZone };
}

const DENIED: NumberingState = { status: "error", message: "You don't have access to manage numbering sequences. Ask an administrator if you need it." };

function failed(error: unknown): NumberingState {
  if (error instanceof NumberingError) return { status: "error", message: error.message };
  throw error;
}

function revalidate(sequenceId?: string) {
  revalidatePath("/settings/registry/sequences");
  if (sequenceId) revalidatePath(`/settings/registry/sequences/${sequenceId}`);
}

export async function createSequenceAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  try {
    const { sequenceId } = await createOfficialSequence(
      current,
      {
        name: text(formData, "name"),
        code: text(formData, "code") || text(formData, "name"),
        description: text(formData, "description") || null,
        config: configFrom(formData),
      },
      await getAuditRequestMetadata(formData),
    );
    revalidate();
    return { status: "success", message: "Sequence created as a draft. Review the preview, then publish it.", sequenceId };
  } catch (error) {
    return failed(error);
  }
}

export async function saveDraftAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  const sequenceId = text(formData, "sequenceId");
  const effective = text(formData, "effectiveFrom");
  try {
    await saveDraftVersion(
      current,
      sequenceId,
      {
        config: configFrom(formData),
        effectiveFrom: effective ? zonedDayStartUtcSafe(effective, current.timeZone) : null,
        notes: text(formData, "notes") || null,
      },
      await getAuditRequestMetadata(formData),
    );
    revalidate(sequenceId);
    return { status: "success", message: "Draft saved. Publish it to start using it." };
  } catch (error) {
    return failed(error);
  }
}

export async function checkPublishAction(sequenceId: string): Promise<PublishCheck | null> {
  const current = await actor();
  if (!current) return null;
  return checkDraftForPublish(current, sequenceId);
}

export async function publishDraftAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  const sequenceId = text(formData, "sequenceId");
  try {
    const { versionNumber, scheduled } = await publishDraft(current, sequenceId, await getAuditRequestMetadata(formData));
    revalidate(sequenceId);
    revalidatePath("/registry", "layout");
    return {
      status: "success",
      message: scheduled
        ? `Version ${versionNumber} is scheduled. The current format applies until its effective date.`
        : `Version ${versionNumber} is now in use. References already issued are unchanged.`,
    };
  } catch (error) {
    return failed(error);
  }
}

export async function discardDraftAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  const sequenceId = text(formData, "sequenceId");
  try {
    await discardDraft(current, sequenceId, await getAuditRequestMetadata(formData));
    revalidate(sequenceId);
    return { status: "success", message: "Draft discarded." };
  } catch (error) {
    return failed(error);
  }
}

export async function setNextNumberAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  const sequenceId = text(formData, "sequenceId");
  const raw = text(formData, "nextValue");
  if (!/^\d{1,15}$/.test(raw)) return { status: "error", message: "Enter the next number as a whole number." };
  if (text(formData, "confirm") !== "on") {
    return { status: "error", message: "Tick the confirmation box to set the number." };
  }
  try {
    const { nextReference } = await setNextNumber(
      current,
      sequenceId,
      { scopeKey: text(formData, "scopeKey") || "ORG", nextValue: BigInt(raw), reason: text(formData, "reason") },
      await getAuditRequestMetadata(formData),
    );
    revalidate(sequenceId);
    return { status: "success", message: `The next reference will be ${nextReference}.` };
  } catch (error) {
    return failed(error);
  }
}

export async function setSequenceActiveAction(_previous: NumberingState, formData: FormData): Promise<NumberingState> {
  const current = await actor();
  if (!current) return DENIED;
  const sequenceId = text(formData, "sequenceId");
  const active = text(formData, "active") === "true";
  try {
    await setSequenceActive(current, sequenceId, active, text(formData, "reason"), await getAuditRequestMetadata(formData));
    revalidate(sequenceId);
    return { status: "success", message: active ? "Sequence reactivated." : "Sequence suspended. No references can be issued from it." };
  } catch (error) {
    return failed(error);
  }
}
