import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere, staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";
import {
  localDateIn,
  periodKeyFor,
  previewScheme,
  schemeConfigFromRow,
} from "@/src/modules/numbering/lib/numbering-format";
import { defaultSimpleFormat, describeFormat, simpleFormatFromConfig } from "@/src/modules/numbering/lib/simple-format";
import { findEffectiveVersion } from "@/src/modules/numbering/services/numbering-service";
import type { TypeNumberingValues, TypeSetupValues } from "@/src/modules/registry/components/type-setup-form";
import { libraryType } from "@/src/modules/registry/lib/type-library";

/** Option lists for the reference type form. */
export async function getTypeFormOptions(organizationId: string) {
  const [sequences, destinations, categories, departments, users] = await Promise.all([
    prisma.numberingSequence.findMany({
      where: { organizationId, kind: "OFFICIAL", archivedAt: null },
      select: { id: true, name: true, sequenceCode: true },
      orderBy: { name: "asc" },
    }),
    prisma.registryDestination.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.registryCategory.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.department.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: { organizationId, isActive: true, archivedAt: null, ...staffOnlyUserWhere() },
      select: { id: true, firstName: true, lastName: true, email: true, employeeId: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
  ]);
  // Each person's department (through their employee record), so the form
  // can show who sits outside the ticked departments.
  const employeeIds = users.map((user) => user.employeeId).filter((id): id is string => Boolean(id));
  const employees = employeeIds.length
    ? await prisma.employee.findMany({ where: { id: { in: employeeIds }, organizationId, ...staffOnlyEmployeeWhere() }, select: { id: true, departmentId: true } })
    : [];
  const departmentOf = new Map(employees.map((employee) => [employee.id, employee.departmentId]));
  const departmentName = new Map(departments.map((department) => [department.id, department.name]));
  const people = users.map((user) => {
    const departmentId = (user.employeeId && departmentOf.get(user.employeeId)) || null;
    return {
      id: user.id,
      name: `${user.firstName} ${user.lastName}`.trim() || user.email,
      email: user.email,
      departmentId,
      departmentName: departmentId ? (departmentName.get(departmentId) ?? null) : null,
    };
  });
  return {
    sequences: sequences.map((sequence) => ({ id: sequence.id, name: sequence.name ?? sequence.sequenceCode })),
    destinations,
    categories,
    departments,
    people,
  };
}

/**
 * Everything the one-step type form needs: the type's values, its
 * numbering read back into plain choices, and other types' numbering it
 * could share. `template` prefills a new type from a starting template.
 */
export async function getTypeSetup(organizationId: string, typeId: string | null, timeZone: string, template?: string) {
  const now = new Date();
  const [type, options, otherTypes] = await Promise.all([
    typeId ? prisma.registryReferenceType.findFirst({ where: { id: typeId, organizationId } }) : null,
    getTypeFormOptions(organizationId),
    prisma.registryReferenceType.findMany({
      where: { organizationId, sequenceId: { not: null }, ...(typeId ? { id: { not: typeId } } : {}) },
      select: { name: true, sequenceId: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (typeId && !type) return null;
  const preset = !type && template ? libraryType(template) : undefined;

  const values: TypeSetupValues = {
    id: type?.id ?? "",
    name: type?.name ?? preset?.name ?? "",
    code: type?.code ?? preset?.code ?? "",
    description: type?.description ?? preset?.description ?? "",
    trackingMode: type?.trackingMode ?? preset?.trackingMode ?? "NUMBERING_ONLY",
    recordKind: type?.recordKind ?? preset?.recordKind ?? "GENERAL",
    issuerMode: type?.issuerMode ?? (preset?.external ? "EXTERNAL" : "INTERNAL"),
    descriptionRequired: type?.descriptionRequired ?? true,
    defaultConfidentiality: type?.defaultConfidentiality ?? preset?.confidentiality ?? "NORMAL",
    defaultDestinationId: type?.defaultDestinationId ?? "",
    defaultCategoryId: type?.defaultCategoryId ?? "",
    issuingDepartmentIds: type?.issuingDepartmentIds ?? [],
    issuingUserIds: type?.issuingUserIds ?? [],
    isActive: type?.isActive ?? true,
    sortOrder: type?.sortOrder ?? 0,
  };

  const numbering: TypeNumberingValues = {
    mode: "own",
    format: defaultSimpleFormat(values.code),
    sharedSequenceId: "",
    sequenceId: type?.sequenceId ?? null,
    issuedCount: 0,
    lastValue: null,
    pattern: null,
    nextReference: null,
    sharedWith: [],
  };
  if (type?.sequenceId) {
    const sequenceId = type.sequenceId;
    const [version, issuedCount] = await Promise.all([
      findEffectiveVersion(prisma, sequenceId, now).then(
        async (effective) => effective ?? (await prisma.numberingSchemeVersion.findFirst({ where: { sequenceId, status: "DRAFT" } })),
      ),
      prisma.numberIssuance.count({ where: { sequenceId } }),
    ]);
    numbering.issuedCount = issuedCount;
    numbering.sharedWith = otherTypes.filter((other) => other.sequenceId === sequenceId).map((other) => other.name);
    if (version) {
      const config = schemeConfigFromRow(version);
      const { format, simple } = simpleFormatFromConfig(config);
      const date = localDateIn(now, timeZone);
      const counter =
        config.scope === "ORGANISATION"
          ? await prisma.numberingCounter.findUnique({
              where: { sequenceId_periodKey_scopeKey: { sequenceId, periodKey: periodKeyFor(date, config), scopeKey: "ORG" } },
              select: { lastValue: true },
            })
          : null;
      numbering.format = format;
      numbering.lastValue = counter?.lastValue?.toString() ?? null;
      numbering.pattern = config.pattern;
      numbering.nextReference = previewScheme(
        config,
        counter?.lastValue ?? null,
        { date, typeCode: type.code, departmentCode: "HR", divisionCode: null },
        1,
      ).next;
      // Shared with another type: shown as sharing (its own choice to leave).
      if (numbering.sharedWith.length > 0) {
        numbering.mode = "shared";
        numbering.sharedSequenceId = sequenceId;
      } else if (!simple) {
        numbering.mode = "keep";
      }
    }
  }

  // Other types' numbering, once each, labelled by the types using it.
  const bySequence = new Map<string, string[]>();
  for (const other of otherTypes) {
    if (!other.sequenceId) continue;
    bySequence.set(other.sequenceId, [...(bySequence.get(other.sequenceId) ?? []), other.name]);
  }
  const sharable = [...bySequence.entries()].map(([id, names]) => ({ id, label: names.join(", ") }));

  return { values, numbering, sharable, ...options };
}

/** What each Registry permission lets a role do, in plain words. */
export const REGISTRY_ACCESS_WORDS: Record<string, string> = {
  "registry.generate": "issue references",
  "registry.view_department": "see their department's",
  "registry.view": "see the whole register",
  "registry.view_confidential": "see confidential ones",
  "registry.edit": "update details",
  "registry.cancel": "cancel or void",
  "registry.export": "export",
  "registry.manage": "set up the Registry",
  "registry.numbering.manage": "manage numbering",
};

/** Settings → Registry: the set-up checklist. */
export async function getRegistryOverview(organizationId: string, timeZone: string) {
  const now = new Date();
  const date = localDateIn(now, timeZone);
  const [types, roles, destinations, issued] = await Promise.all([
    prisma.registryReferenceType.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, code: true, isActive: true, sequenceId: true, issuerMode: true, _count: { select: { records: true } } },
    }),
    prisma.role.findMany({
      where: {
        isActive: true,
        OR: [{ organizationId }, { organizationId: null }],
        permissions: { some: { permission: { code: { startsWith: "registry." }, isActive: true } } },
      },
      select: {
        id: true,
        code: true,
        name: true,
        permissions: { where: { permission: { code: { startsWith: "registry." } } }, select: { permission: { select: { code: true } } } },
        _count: { select: { users: { where: { status: "ACTIVE" } } } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.registryDestination.count({ where: { organizationId } }),
    prisma.numberIssuance.count({ where: { organizationId } }),
  ]);
  const rows = await Promise.all(
    types.map(async (type) => {
      if (!type.sequenceId) return { ...type, next: null as string | null, format: null as string | null };
      const version = await findEffectiveVersion(prisma, type.sequenceId, now);
      if (!version) return { ...type, next: null, format: null };
      const config = schemeConfigFromRow(version);
      const counter =
        config.scope === "ORGANISATION"
          ? await prisma.numberingCounter.findUnique({
              where: { sequenceId_periodKey_scopeKey: { sequenceId: type.sequenceId, periodKey: periodKeyFor(date, config), scopeKey: "ORG" } },
              select: { lastValue: true },
            })
          : null;
      const { format, simple } = simpleFormatFromConfig(config);
      return {
        ...type,
        next: previewScheme(config, counter?.lastValue ?? null, { date, typeCode: type.code, departmentCode: "HR", divisionCode: null }, 1).next,
        format: simple && !format.custom ? describeFormat(format) : `Format ${config.pattern}`,
      };
    }),
  );
  const order = Object.keys(REGISTRY_ACCESS_WORDS);
  return {
    types: rows,
    roles: roles.map((role) => ({
      id: role.id,
      name: role.name,
      isSystemAdministrator: role.code === "SYSTEM_ADMINISTRATOR",
      people: role._count.users,
      can: role.permissions
        .map((row) => row.permission.code)
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))
        .map((code) => REGISTRY_ACCESS_WORDS[code] ?? code),
      issues: role.permissions.some((row) => row.permission.code === "registry.generate"),
    })),
    destinations,
    issued,
  };
}
