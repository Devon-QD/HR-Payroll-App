"use server";

import { revalidatePath } from "next/cache";

import {
  JobDescriptionStatus,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  importedRecordFromParsedWord,
  importedRecordHasBody,
} from "@/src/modules/hr/lib/job-description-import";
import { extractDocxHtml } from "@/src/modules/hr/lib/extract-docx-html";
import {
  htmlToPlainLines,
  parseJobDescriptionFromLines,
  parsedWordJobDescriptionHasContent,
} from "@/src/modules/hr/lib/job-description-word-parse";
import { hydrateStubJobDescriptions } from "@/src/modules/hr/lib/hydrate-stub-job-descriptions";
import {
  catalogDepartmentName,
  findCatalogDepartment,
  findExactCatalogPosition,
  matchJobDescriptionPosition,
  normalizeJobDescriptionTitle,
  type CatalogPositionOption,
} from "@/src/modules/hr/lib/match-job-description-position";

const MAX_FILES = 40;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const DOCX_MIME = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/octet-stream",
  "application/zip",
]);

export type JobDescriptionImportRow = {
  fileName: string;
  status: "created" | "updated" | "unmatched" | "invalid";
  message: string;
  positionId?: string;
  jobDescriptionId?: string;
};

export type ImportJobDescriptionsFormState = {
  status: "idle" | "error" | "success";
  message: string;
  results: JobDescriptionImportRow[];
};

function isDocxFile(file: File): boolean {
  const name = file.name.toLowerCase();
  if (name.endsWith(".doc") && !name.endsWith(".docx")) {
    return false;
  }
  return name.endsWith(".docx") || DOCX_MIME.has(file.type);
}

export async function importJobDescriptions(
  _previousState: ImportJobDescriptionsFormState,
  formData: FormData,
): Promise<ImportJobDescriptionsFormState> {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
      results: [],
    };
  }

  const files = formData
    .getAll("files")
    .filter((value): value is File => value instanceof File && value.size > 0);

  if (files.length === 0) {
    return {
      status: "error",
      message: "Choose one or more Word (.docx) job descriptions.",
      results: [],
    };
  }

  if (files.length > MAX_FILES) {
    return {
      status: "error",
      message: `Upload up to ${MAX_FILES} files at a time.`,
      results: [],
    };
  }

  const organization = await prisma.user.findUnique({
    where: { id: actor.actor.userId },
    select: { organizationId: true },
  });

  if (!organization) {
    return {
      status: "error",
      message: "Organization context is required.",
      results: [],
    };
  }

  const [positions, departments] = await Promise.all([
    prisma.position.findMany({
      where: {
        isActive: true,
        department: {
          organizationId: organization.organizationId,
        },
      },
      select: {
        id: true,
        title: true,
        departmentId: true,
        department: {
          select: {
            name: true,
          },
        },
        jobDescriptions: {
          where: {
            isCurrent: true,
            status: "ACTIVE",
          },
          take: 1,
          select: {
            title: true,
          },
        },
      },
    }),
    prisma.department.findMany({
      where: {
        organizationId: organization.organizationId,
      },
      select: {
        id: true,
        name: true,
      },
    }),
  ]);

  const catalogPositions: CatalogPositionOption[] = positions.map(
    (position) => ({
      id: position.id,
      title: position.title,
      departmentId: position.departmentId,
      departmentName: position.department.name,
      currentJobDescriptionTitle: position.jobDescriptions[0]?.title ?? null,
    }),
  );
  const catalogDepartments = departments.map((department) => ({
    id: department.id,
    name: department.name,
  }));

  const metadata = await getAuditRequestMetadata(formData);
  const results: JobDescriptionImportRow[] = [];

  for (const file of files) {
    if (!isDocxFile(file)) {
      results.push({
        fileName: file.name,
        status: "invalid",
        message: "Use a .docx Word file. Older .doc files are not supported.",
      });
      continue;
    }

    if (file.size > MAX_FILE_BYTES) {
      results.push({
        fileName: file.name,
        status: "invalid",
        message: "That file is larger than 8 MB.",
      });
      continue;
    }

    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const html = await extractDocxHtml(buffer);
      const parsed = parseJobDescriptionFromLines(
        htmlToPlainLines(html),
        file.name,
      );

      if (!parsedWordJobDescriptionHasContent(parsed)) {
        results.push({
          fileName: file.name,
          status: "invalid",
          message: "No job description content could be read from this file.",
        });
        continue;
      }

      const record = importedRecordFromParsedWord(
        parsed,
        parsed.jobTitle?.trim() || "Job description",
      );

      if (!importedRecordHasBody(record) || record.title.length < 2) {
        results.push({
          fileName: file.name,
          status: "invalid",
          message: "No job description content could be read from this file.",
        });
        continue;
      }

      const saved = await prisma.$transaction(async (transaction) => {
        const departmentName = catalogDepartmentName(parsed.departmentName);
        const knownDepartment = findCatalogDepartment(
          catalogDepartments,
          departmentName,
        );
        const exactSeat = knownDepartment
          ? findExactCatalogPosition(catalogPositions, {
              departmentId: knownDepartment.id,
              title: record.title,
            })
          : null;
        let seat =
          exactSeat ??
          matchJobDescriptionPosition(catalogPositions, {
            jobTitle: record.title,
            departmentName: parsed.departmentName,
          });
        let createdSeat = false;

        if (!seat) {
          let department = knownDepartment;
          if (!department) {
            department = await transaction.department.create({
              data: {
                organizationId: organization.organizationId,
                name: departmentName,
                isActive: true,
              },
              select: { id: true, name: true },
            });
            catalogDepartments.push(department);
          }

          const existingInDepartment = findExactCatalogPosition(
            catalogPositions,
            {
              departmentId: department.id,
              title: record.title,
            },
          );

          if (existingInDepartment) {
            seat = existingInDepartment;
          } else {
            const createdPosition = await transaction.position.create({
              data: {
                departmentId: department.id,
                title: record.title,
                isActive: true,
              },
              select: { id: true, title: true, departmentId: true },
            });
            seat = {
              id: createdPosition.id,
              title: createdPosition.title,
              departmentId: createdPosition.departmentId,
              departmentName: department.name,
              currentJobDescriptionTitle: record.title,
            };
            catalogPositions.push(seat);
            createdSeat = true;
          }
        } else if (
          normalizeJobDescriptionTitle(seat.title) !==
          normalizeJobDescriptionTitle(record.title)
        ) {
          const clash = findExactCatalogPosition(catalogPositions, {
            departmentId: seat.departmentId,
            title: record.title,
          });
          if (!clash || clash.id === seat.id) {
            await transaction.position.update({
              where: { id: seat.id },
              data: { title: record.title },
            });
            seat = { ...seat, title: record.title };
            const index = catalogPositions.findIndex(
              (position) => position.id === seat!.id,
            );
            if (index >= 0) {
              catalogPositions[index] = seat;
            }
          }
        }

        if (!seat) {
          throw new Error("Unable to resolve a catalog seat.");
        }

        const versions = await transaction.positionJobDescription.findMany({
          where: { positionId: seat.id },
          orderBy: { versionNumber: "desc" },
          select: {
            id: true,
            versionNumber: true,
            isCurrent: true,
          },
        });

        const current = versions.find((version) => version.isCurrent);
        const latestVersion = versions[0]?.versionNumber ?? 0;
        const criteria = record.criteria.map((criterion) => ({
          ...criterion,
          weight: new Prisma.Decimal(criterion.weight),
        }));
        const narrative = {
          title: record.title,
          summary: record.summary,
          positionPurpose: record.positionPurpose,
          reportsTo: record.reportsTo,
          supervisoryResponsibility: record.supervisoryResponsibility,
          subDepartment: record.subDepartment,
          headOfDepartment: record.headOfDepartment,
          qualifications: record.qualifications,
          requiredExperience: record.requiredExperience,
          workingConditions: record.workingConditions,
          decisionMakingAuthority: record.decisionMakingAuthority,
          knowledgeSkillsAbilities: record.knowledgeSkillsAbilities,
          confidentiality: record.confidentiality,
          revisionsNote: record.revisionsNote,
        };

        if (current) {
          await transaction.jobDescriptionCriterion.deleteMany({
            where: { jobDescriptionId: current.id },
          });

          const updated = await transaction.positionJobDescription.update({
            where: { id: current.id },
            data: {
              ...narrative,
              status: JobDescriptionStatus.ACTIVE,
              isCurrent: true,
              effectiveFrom: new Date(),
              effectiveUntil: null,
              criteria: { create: criteria },
            },
            select: { id: true },
          });

          await transaction.auditEvent.create({
            data: {
              userId: actor.actor.userId,
              moduleKey: "hr",
              action: "UPDATE",
              entityType: "PositionJobDescription",
              entityId: updated.id,
              description: `Imported job description for ${record.title} from ${file.name}.`,
              newValues: {
                fileName: file.name,
                positionId: seat.id,
                title: record.title,
                criterionCount: criteria.length,
                createdSeat,
              },
              ipAddress: metadata.ipAddress,
              userAgent: metadata.userAgent,
              clientHostName: metadata.clientHostName,
            },
          });

          return {
            id: updated.id,
            created: false,
            createdSeat,
            seat,
          };
        }

        const created = await transaction.positionJobDescription.create({
          data: {
            positionId: seat.id,
            versionNumber: latestVersion + 1,
            ...narrative,
            status: JobDescriptionStatus.ACTIVE,
            isCurrent: true,
            effectiveFrom: new Date(),
            effectiveUntil: null,
            criteria: { create: criteria },
          },
          select: { id: true },
        });

        await transaction.auditEvent.create({
          data: {
            userId: actor.actor.userId,
            moduleKey: "hr",
            action: "CREATE",
            entityType: "PositionJobDescription",
            entityId: created.id,
            description: `Imported job description for ${record.title} from ${file.name}.`,
            newValues: {
              fileName: file.name,
              positionId: seat.id,
              title: record.title,
              criterionCount: criteria.length,
              createdSeat,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return {
          id: created.id,
          created: true,
          createdSeat,
          seat,
        };
      });

      const seatLabel = `${record.title} · ${saved.seat.departmentName}`;
      results.push({
        fileName: file.name,
        status: saved.created || saved.createdSeat ? "created" : "updated",
        message: saved.createdSeat
          ? `Added ${seatLabel} (new position).`
          : saved.created
            ? `Added ${seatLabel}.`
            : `Updated the current version for ${seatLabel}.`,
        positionId: saved.seat.id,
        jobDescriptionId: saved.id,
      });
    } catch (error) {
      console.error("Unable to import job description:", error);
      results.push({
        fileName: file.name,
        status: "invalid",
        message: "This Word file could not be read.",
      });
    }
  }

  await prisma.$transaction((transaction) =>
    hydrateStubJobDescriptions(transaction, organization.organizationId),
  );

  revalidatePath("/people/structure/job-descriptions");
  revalidatePath("/people/structure");
  revalidatePath("/people/employees");
  revalidatePath("/me/job-description");

  const created = results.filter((row) => row.status === "created").length;
  const updated = results.filter((row) => row.status === "updated").length;
  const invalid = results.filter((row) => row.status === "invalid").length;
  const imported = created + updated;

  if (imported === 0) {
    return {
      status: "error",
      message: "None of the files could be imported.",
      results,
    };
  }

  const extras = [invalid > 0 ? `${invalid} unreadable` : null].filter(Boolean);

  return {
    status: "success",
    message:
      extras.length > 0
        ? `Imported ${imported} job description${imported === 1 ? "" : "s"} (${extras.join(", ")}).`
        : `Imported ${imported} job description${imported === 1 ? "" : "s"}.`,
    results,
  };
}
