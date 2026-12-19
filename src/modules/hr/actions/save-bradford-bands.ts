"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  BRADFORD_BANDS_SETTING,
  DEFAULT_BRADFORD_BANDS,
  parseBradfordBands,
  type BradfordBand,
} from "@/src/modules/reports/lib/leave-report-math";

export type BradfordBandsState = {
  status: "idle" | "error" | "success";
  message: string;
};

const TONES: BradfordBand["tone"][] = ["neutral", "warning", "danger"];

/** Read the three bands from the form; null with a message when they don't make sense. */
function readBradfordBandsForm(formData: FormData): { bands: BradfordBand[] } | { error: string } {
  if (formData.get("reset") === "1") return { bands: DEFAULT_BRADFORD_BANDS };
  const bands: BradfordBand[] = [];
  let previous = -1;
  for (let i = 0; i < 3; i += 1) {
    const label = String(formData.get(`label${i}`) ?? "").trim();
    if (!label) return { error: "Give every band a name." };
    if (label.length > 40) return { error: "Keep band names to 40 characters." };
    if (i < 2) {
      const raw = String(formData.get(`upTo${i}`) ?? "").trim();
      const upTo = Number(raw);
      if (!raw || !Number.isInteger(upTo) || upTo < 0) return { error: "Band limits must be whole numbers." };
      if (upTo <= previous) return { error: "Each band must end higher than the one before it." };
      previous = upTo;
      bands.push({ upTo, label, tone: TONES[i]! });
    } else {
      bands.push({ upTo: null, label, tone: TONES[i]! });
    }
  }
  return { bands };
}

/** Settings → Leave → Absence patterns: the Bradford score bands. HR only; audited. */
export async function saveBradfordBands(
  _previous: BradfordBandsState,
  formData: FormData,
): Promise<BradfordBandsState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const read = readBradfordBandsForm(formData);
  if ("error" in read) return { status: "error", message: read.error };
  const value = read.bands;

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: BRADFORD_BANDS_SETTING } },
    select: { value: true, status: true },
  });
  const before = existing?.status === ConfigurationStatus.ACTIVE ? parseBradfordBands(existing.value) : null;
  if (before && JSON.stringify(before) === JSON.stringify(value)) {
    return { status: "success", message: "No change: the bands are already set to that." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: BRADFORD_BANDS_SETTING } },
      update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: BRADFORD_BANDS_SETTING,
        moduleKey: "leave",
        name: "Bradford score bands",
        description: "How the leave register labels a person's sick-leave Bradford score.",
        dataType: SettingDataType.JSON,
        value,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: BRADFORD_BANDS_SETTING,
      description: `Bradford score bands set to ${value.map((b) => `${b.label}${b.upTo == null ? "" : ` (up to ${b.upTo})`}`).join(", ")}.`,
      oldValues: before ? { bands: before } : null,
      newValues: { bands: value },
      ...metadata,
    });
  });

  revalidatePath("/people/leave/absence-patterns");
  revalidatePath("/reports/people/leave-register");
  return { status: "success", message: "Bands saved. The leave register uses them straight away." };
}
