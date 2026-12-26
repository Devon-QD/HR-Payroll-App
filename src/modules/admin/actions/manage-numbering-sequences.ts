"use server";

import { revalidatePath } from "next/cache";

import { SequenceResetFrequency } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { inOrg } from "@/src/modules/auth/lib/tenant-scope";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  currentNumberFromNextNumber,
  parseNonNegativeBigInt,
} from "@/src/modules/admin/lib/numbering-sequence";

export type NumberingSequenceFormState = {
  status: "idle" | "success" | "error" | "conflict";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

export async function saveNumberingSequences(
  _previousState: NumberingSequenceFormState,
  formData: FormData,
): Promise<NumberingSequenceFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_sequence",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const organizationId = await requireSessionOrganizationId();

  const sequenceIds = formData
    .getAll("sequenceIds")
    .filter((value): value is string => typeof value === "string");

  if (sequenceIds.length === 0) {
    return {
      status: "error",
      message: "No numbering sequences were submitted.",
    };
  }

  try {
    const { ipAddress, userAgent, clientHostName } =
      await getAuditRequestMetadata(formData);

    const result = await prisma.$transaction(async (transaction) => {
      for (const sequenceId of sequenceIds) {
        const submittedVersion = Number(
          textValue(formData, `version:${sequenceId}`),
        );

        const current = await transaction.numberingSequence.findUnique({
          where: {
            id: sequenceId,
            ...inOrg(organizationId),
            kind: "SYSTEM",
          },
        });

        if (!current) {
          return {
            outcome: "missing" as const,
          };
        }

        if (
          !Number.isInteger(submittedVersion) ||
          current.version !== submittedVersion
        ) {
          return {
            outcome: "conflict" as const,
          };
        }

        const prefix = nullableText(formData, `prefix:${sequenceId}`);
        const suffix = nullableText(formData, `suffix:${sequenceId}`);
        const minimumLength = Number(
          textValue(formData, `minimumLength:${sequenceId}`),
        );
        const resetFrequencyValue = textValue(
          formData,
          `resetFrequency:${sequenceId}`,
        );
        const isActive = formData.get(`isActive:${sequenceId}`) === "on";
        const nextNumberRaw = textValue(formData, `nextNumber:${sequenceId}`);
        const parsedNext = parseNonNegativeBigInt(nextNumberRaw);

        if (parsedNext === null || parsedNext < BigInt(1)) {
          return {
            outcome: "invalid-next" as const,
          };
        }

        let nextCurrentNumber: bigint;

        try {
          nextCurrentNumber = currentNumberFromNextNumber(parsedNext);
        } catch {
          return {
            outcome: "invalid-next" as const,
          };
        }

        if (
          !Number.isInteger(minimumLength) ||
          minimumLength < 1 ||
          minimumLength > 20
        ) {
          return {
            outcome: "invalid-length" as const,
          };
        }

        if (
          !Object.values(SequenceResetFrequency).includes(
            resetFrequencyValue as SequenceResetFrequency,
          )
        ) {
          return {
            outcome: "invalid-frequency" as const,
          };
        }

        if ((prefix?.length ?? 0) > 30 || (suffix?.length ?? 0) > 30) {
          return {
            outcome: "invalid-affix" as const,
          };
        }

        const updateResult = await transaction.numberingSequence.updateMany({
          where: {
            id: sequenceId,
            version: submittedVersion,
          },
          data: {
            prefix,
            suffix,
            minimumLength,
            resetFrequency: resetFrequencyValue as SequenceResetFrequency,
            isActive,
            currentNumber: nextCurrentNumber,
            version: {
              increment: 1,
            },
          },
        });

        if (updateResult.count !== 1) {
          return {
            outcome: "conflict" as const,
          };
        }

        const updated = await transaction.numberingSequence.findUniqueOrThrow({
          where: {
            id: sequenceId,
          },
        });

        const changed =
          current.prefix !== updated.prefix ||
          current.suffix !== updated.suffix ||
          current.minimumLength !== updated.minimumLength ||
          current.resetFrequency !== updated.resetFrequency ||
          current.isActive !== updated.isActive ||
          current.currentNumber !== updated.currentNumber;

        if (changed) {
          await transaction.auditEvent.create({
            data: {
              userId: actor.actor.userId,
              moduleKey: "administration",
              action: "UPDATE",
              entityType: "NumberingSequence",
              entityId: updated.id,
              description: `Updated numbering sequence ${updated.sequenceCode}.`,
              oldValues: {
                sequenceCode: current.sequenceCode,
                prefix: current.prefix,
                suffix: current.suffix,
                currentNumber: current.currentNumber.toString(),
                minimumLength: current.minimumLength,
                resetFrequency: current.resetFrequency,
                isActive: current.isActive,
                version: current.version,
              },
              newValues: {
                sequenceCode: updated.sequenceCode,
                prefix: updated.prefix,
                suffix: updated.suffix,
                currentNumber: updated.currentNumber.toString(),
                minimumLength: updated.minimumLength,
                resetFrequency: updated.resetFrequency,
                isActive: updated.isActive,
                version: updated.version,
              },
              ipAddress,
              userAgent,
              clientHostName,
            },
          });
        }
      }

      return {
        outcome: "updated" as const,
      };
    });

    if (result.outcome === "missing") {
      return {
        status: "error",
        message: "One of the numbering sequences has been removed. Refresh the page and choose again.",
      };
    }

    if (result.outcome === "conflict") {
      return {
        status: "conflict",
        message:
          "A numbering sequence was updated elsewhere. Refresh the page before saving again.",
      };
    }

    if (result.outcome === "invalid-length") {
      return {
        status: "error",
        message: "Minimum length must be between 1 and 20.",
      };
    }

    if (result.outcome === "invalid-frequency") {
      return {
        status: "error",
        message: "Choose how often the numbers start again (for example every year), then try again.",
      };
    }

    if (result.outcome === "invalid-affix") {
      return {
        status: "error",
        message: "Keep the text before and after the number to 30 characters or fewer.",
      };
    }

    if (result.outcome === "invalid-next") {
      return {
        status: "error",
        message: "Next number must be a whole number of at least 1.",
      };
    }

    revalidatePath("/administration/numbering-sequences");
    revalidatePath("/administration/numbering-sequences/edit");

    return {
      status: "success",
      message: "Numbering sequences saved successfully.",
    };
  } catch (error: unknown) {
    console.error("Unable to save numbering sequences:", error);

    return {
      status: "error",
      message:
        "Numbering sequences could not be saved. Please try again. If it keeps happening, tell whoever looks after the app.",
    };
  }
}

export async function resetNumberingSequence(
  _previousState: NumberingSequenceFormState,
  formData: FormData,
): Promise<NumberingSequenceFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_sequence",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const organizationId = await requireSessionOrganizationId();

  const id = textValue(formData, "id");
  const submittedVersion = Number(textValue(formData, "version"));

  if (!id || !Number.isInteger(submittedVersion)) {
    return {
      status: "error",
      message: "Choose a numbering sequence, then try again.",
    };
  }

  try {
    const { ipAddress, userAgent, clientHostName } =
      await getAuditRequestMetadata(formData);

    const result = await prisma.$transaction(async (transaction) => {
      const current = await transaction.numberingSequence.findUnique({
        where: {
          id,
          ...inOrg(organizationId),
          kind: "SYSTEM",
        },
      });

      if (!current) {
        return { outcome: "missing" as const };
      }

      if (current.version !== submittedVersion) {
        return { outcome: "conflict" as const };
      }

      const updateResult = await transaction.numberingSequence.updateMany({
        where: {
          id,
          version: submittedVersion,
        },
        data: {
          currentNumber: BigInt(0),
          lastResetAt: new Date(),
          version: {
            increment: 1,
          },
        },
      });

      if (updateResult.count !== 1) {
        return { outcome: "conflict" as const };
      }

      const updated = await transaction.numberingSequence.findUniqueOrThrow({
        where: {
          id,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "administration",
          action: "RESET",
          entityType: "NumberingSequence",
          entityId: updated.id,
          description: `Reset numbering sequence ${updated.sequenceCode} to zero.`,
          oldValues: {
            currentNumber: current.currentNumber.toString(),
            lastResetAt: current.lastResetAt,
            version: current.version,
          },
          newValues: {
            currentNumber: updated.currentNumber.toString(),
            lastResetAt: updated.lastResetAt,
            version: updated.version,
          },
          ipAddress,
          userAgent,
          clientHostName,
        },
      });

      return {
        outcome: "reset" as const,
        sequenceCode: updated.sequenceCode,
      };
    });

    if (result.outcome === "missing") {
      return {
        status: "error",
        message: "One of the numbering sequences has been removed. Refresh the page and choose again.",
      };
    }

    if (result.outcome === "conflict") {
      return {
        status: "conflict",
        message:
          "This numbering sequence was updated elsewhere. Refresh the page before resetting again.",
      };
    }

    revalidatePath("/administration/numbering-sequences");
    revalidatePath("/administration/numbering-sequences/edit");

    return {
      status: "success",
      message: `Sequence ${result.sequenceCode} reset to zero. The next issued number will be 1.`,
    };
  } catch (error: unknown) {
    console.error("Unable to reset numbering sequence:", error);

    return {
      status: "error",
      message:
        "The numbering sequence could not be reset. Please try again. If it keeps happening, tell whoever looks after the app.",
    };
  }
}
