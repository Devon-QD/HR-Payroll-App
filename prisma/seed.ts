import "dotenv/config";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  ConfigurationStatus,
  OrganizationStatus,
  PrismaClient,
  RoleAssignmentStatus,
  SequenceResetFrequency,
  SettingDataType,
  UserAccountStatus,
} from "../generated/prisma/client";
import { hashPassword } from "../src/modules/auth/lib/password";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not configured. Add it to the project .env file.",
  );
}

const adapter = new PrismaPg({
  connectionString,
});

const prisma = new PrismaClient({
  adapter,
  log: ["error", "warn"],
});

const organizationId = "org-q-nxus-main";
const administratorRoleId = "role-system-administrator";
const administratorUserId = "user-devon-admin";

const permissions = [
  {
    code: "administration.view",
    name: "View administration",
    moduleKey: "administration",
  },
  {
    code: "administration.manage",
    name: "Manage administration",
    moduleKey: "administration",
  },
  {
    code: "administration.view_health",
    name: "View system health",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_organization",
    name: "Manage organizations",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_business_unit",
    name: "Manage business units",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_location",
    name: "Manage locations",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_reference_data",
    name: "Manage reference data",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_feature",
    name: "Manage feature controls",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_domain_setting",
    name: "Manage domain settings",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_sequence",
    name: "Manage numbering sequences",
    moduleKey: "administration",
  },
  {
    code: "identity.user.view",
    name: "View users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.create",
    name: "Create users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.update",
    name: "Update users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.suspend",
    name: "Suspend users",
    moduleKey: "identity",
  },
  {
    code: "identity.role.view",
    name: "View roles",
    moduleKey: "identity",
  },
  {
    code: "identity.role.manage",
    name: "Manage roles",
    moduleKey: "identity",
  },
  {
    code: "identity.permission.view",
    name: "View permissions",
    moduleKey: "identity",
  },
  {
    code: "audit.view",
    name: "View audit events",
    moduleKey: "audit",
  },
  {
    code: "notification.view_own",
    name: "View own notifications",
    moduleKey: "notifications",
  },
];

/**
 * New installs get one unnamed organisation in DRAFT; the first administrator
 * names it at first sign-in (/setup). Create-only: an existing organisation is
 * never renamed or changed by re-running the seed.
 */
async function seedOrganization(): Promise<void> {
  await prisma.organization.upsert({
    where: {
      id: organizationId,
    },
    update: {},
    create: {
      id: organizationId,
      code: "ORG",
      name: "New organisation",
      status: OrganizationStatus.DRAFT,
      isActive: true,
      defaultTimeZone: "America/Port_of_Spain",
      defaultCurrency: "TTD",
      defaultLanguage: "en",
      dateFormat: "dd/MM/yyyy",
      firstDayOfWeek: 1,
    },
  });
}

async function seedBusinessUnits(): Promise<void> {
  await prisma.businessUnit.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "CORPORATE",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "CORPORATE",
      name: "Corporate Services",
      description: "Corporate and shared administrative services.",
      status: ConfigurationStatus.ACTIVE,
    },
  });

  await prisma.businessUnit.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "OPERATIONS",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "OPERATIONS",
      name: "Operations",
      description: "Core operational business services.",
      status: ConfigurationStatus.ACTIVE,
    },
  });
}

async function seedLocations(): Promise<void> {
  await prisma.location.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "HEAD-OFFICE",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "HEAD-OFFICE",
      name: "Head Office",
      locationType: "OFFICE",
      countryCode: "TT",
      timeZone: "America/Port_of_Spain",
      status: ConfigurationStatus.ACTIVE,
    },
  });

  await prisma.location.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "REMOTE",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "REMOTE",
      name: "Remote",
      locationType: "REMOTE",
      countryCode: "TT",
      timeZone: "America/Port_of_Spain",
      status: ConfigurationStatus.ACTIVE,
    },
  });
}

async function seedReferenceData(): Promise<void> {
  const locationTypeSet = await prisma.referenceDataSet.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "LOCATION_TYPE",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "LOCATION_TYPE",
      name: "Location Types",
      description: "Valid types of Organization locations.",
      moduleKey: "administration",
      status: ConfigurationStatus.ACTIVE,
    },
  });

  const locationTypes = [
    ["OFFICE", "Office", 10],
    ["BRANCH", "Branch", 20],
    ["WAREHOUSE", "Warehouse", 30],
    ["WORK_SITE", "Work Site", 40],
    ["REMOTE", "Remote", 50],
    ["DATA_CENTRE", "Data Centre", 60],
  ] as const;

  for (const [code, label, sortOrder] of locationTypes) {
    await prisma.referenceDataValue.upsert({
      where: {
        dataSetId_code: {
          dataSetId: locationTypeSet.id,
          code,
        },
      },
      update: {},
      create: {
        dataSetId: locationTypeSet.id,
        code,
        label,
        sortOrder,
        status: ConfigurationStatus.ACTIVE,
      },
    });
  }
}

async function seedFeatureControls(): Promise<void> {
  const features = [
    ["people", true],
    ["payroll", true],
    ["leave", true],
    ["recruitment", true],
    ["onboarding", true],
    ["offboarding", true],
    ["assets", true],
    ["workflow", true],
    ["notifications", true],
    ["reporting", true],
  ] as const;

  for (const [featureCode, isEnabled] of features) {
    await prisma.featureControl.upsert({
      where: {
        organizationId_featureCode: {
          organizationId,
          featureCode,
        },
      },
      update: {},
      create: {
        organizationId,
        featureCode,
        isEnabled,
        status: ConfigurationStatus.ACTIVE,
        reason: "Initial Q-NXUS platform configuration.",
      },
    });
  }

  const {
    seedPayrollBankingFeatureControls,
  } = await import("./seed-financial-institutions");
  await seedPayrollBankingFeatureControls(prisma, organizationId);
}

async function seedDomainSettings(): Promise<void> {
  const settings = [
    {
      settingCode: "identity.mfa_required",
      moduleKey: "identity",
      name: "Require multi-factor authentication",
      dataType: SettingDataType.BOOLEAN,
      value: false,
    },
    {
      settingCode: "leave.workflow",
      moduleKey: "leave",
      name: "Leave approval workflow",
      description:
        "Controls leave acknowledgement and final approval behaviour. Final approver is a Position (typically General Manager). Prefer People → Leave workflow for editing.",
      dataType: SettingDataType.JSON,
      value: {
        mode: "MANAGER_THEN_HR",
        finalApproverPositionId: null,
        requireAllAcksBeforeFinal: true,
        ackOrder: "ANY",
        categoryPipelines: {
          SICK: {
            kind: "ACKNOWLEDGE",
            steps: [
              {
                assigneeKind: "IMMEDIATE_SUPERVISOR",
                label: "Immediate supervisor",
              },
              {
                assigneeKind: "CAPABILITY",
                capabilityCode: "leave.manage",
                label: "HR verification",
              },
            ],
          },
          VACATION: {
            kind: "APPROVE",
            steps: [
              {
                assigneeKind: "IMMEDIATE_SUPERVISOR",
                label: "Authorized manager or eligible officer",
              },
              {
                assigneeKind: "CAPABILITY",
                capabilityCode: "leave.manage",
                label: "HR verification",
              },
            ],
          },
          PERSONAL: {
            kind: "APPROVE",
            steps: [
              {
                assigneeKind: "IMMEDIATE_SUPERVISOR",
                label: "Authorized manager or eligible officer",
              },
              {
                assigneeKind: "CAPABILITY",
                capabilityCode: "leave.manage",
                label: "HR verification",
              },
            ],
          },
          OTHER: {
            kind: "APPROVE",
            steps: [
              {
                assigneeKind: "IMMEDIATE_SUPERVISOR",
                label: "Authorized manager or eligible officer",
              },
              {
                assigneeKind: "CAPABILITY",
                capabilityCode: "leave.manage",
                label: "HR verification",
              },
            ],
          },
        },
      },
    },
  ] as const;

  for (const setting of settings) {
    const existing = await prisma.domainSetting.findUnique({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: setting.settingCode,
        },
      },
      select: { id: true },
    });

    if (existing) {
      await prisma.domainSetting.update({
        where: { id: existing.id },
        data: {
          moduleKey: setting.moduleKey,
          name: setting.name,
          description:
            "description" in setting ? setting.description : undefined,
          dataType: setting.dataType,
          // Preserve existing values so admin workflow config is not reset.
          ...(setting.settingCode === "leave.workflow"
            ? {}
            : { value: setting.value }),
          status: ConfigurationStatus.ACTIVE,
        },
      });
    } else {
      await prisma.domainSetting.create({
        data: {
          organizationId,
          settingCode: setting.settingCode,
          moduleKey: setting.moduleKey,
          name: setting.name,
          description:
            "description" in setting ? setting.description : undefined,
          dataType: setting.dataType,
          value: setting.value,
          status: ConfigurationStatus.ACTIVE,
        },
      });
    }
  }
}

async function seedNumberingSequences(): Promise<void> {
  const sequences = [
    {
      sequenceCode: "EMPLOYEE",
      prefix: "EMP-",
      minimumLength: 5,
      resetFrequency: SequenceResetFrequency.NEVER,
    },
    {
      // Board members have their own counter (v0.51.0).
      sequenceCode: "BOARD_MEMBER",
      prefix: "BRD-",
      minimumLength: 4,
      resetFrequency: SequenceResetFrequency.NEVER,
    },
    {
      sequenceCode: "CONTRACT",
      prefix: "CON-",
      minimumLength: 5,
      resetFrequency: SequenceResetFrequency.ANNUALLY,
    },
    {
      sequenceCode: "LEAVE_REQUEST",
      prefix: "LVR-",
      minimumLength: 6,
      resetFrequency: SequenceResetFrequency.ANNUALLY,
    },
    {
      sequenceCode: "PAY_RUN",
      prefix: "PAY-",
      minimumLength: 6,
      resetFrequency: SequenceResetFrequency.ANNUALLY,
    },
    {
      sequenceCode: "ASSET",
      prefix: "AST-",
      minimumLength: 6,
      resetFrequency: SequenceResetFrequency.NEVER,
    },
  ];

  for (const sequence of sequences) {
    await prisma.numberingSequence.upsert({
      where: {
        organizationId_sequenceCode: {
          organizationId,
          sequenceCode: sequence.sequenceCode,
        },
      },
      update: {},
      create: {
        organizationId,
        sequenceCode: sequence.sequenceCode,
        prefix: sequence.prefix,
        minimumLength: sequence.minimumLength,
        resetFrequency: sequence.resetFrequency,
        isActive: true,
      },
    });
  }
}

async function seedPermissions(): Promise<void> {
  for (const permission of permissions) {
    await prisma.permission.upsert({
      where: {
        code: permission.code,
      },
      update: {
        name: permission.name,
        moduleKey: permission.moduleKey,
        isActive: true,
      },
      create: {
        code: permission.code,
        name: permission.name,
        moduleKey: permission.moduleKey,
        isActive: true,
      },
    });
  }
}

async function seedRoles(): Promise<void> {
  await prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "SYSTEM_ADMINISTRATOR",
      },
    },
    update: {},
    create: {
      id: administratorRoleId,
      organizationId,
      code: "SYSTEM_ADMINISTRATOR",
      name: "System Administrator",
      description: "Full platform administration access.",
      isSystem: true,
      isActive: true,
    },
  });

  await prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "HR_ADMINISTRATOR",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "HR_ADMINISTRATOR",
      name: "HR Administrator",
      description: "Administration of Employees and workforce records.",
      isSystem: true,
      isActive: true,
    },
  });

  await prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "EMPLOYEE",
      },
    },
    update: {},
    create: {
      organizationId,
      code: "EMPLOYEE",
      name: "Employee",
      description: "Standard Employee self-service access.",
      isSystem: true,
      isActive: true,
    },
  });
}

async function seedRolePermissions(): Promise<void> {
  const administratorRole = await prisma.role.findUniqueOrThrow({
    where: {
      organizationId_code: {
        organizationId,
        code: "SYSTEM_ADMINISTRATOR",
      },
    },
  });

  const allPermissions = await prisma.permission.findMany({
    where: {
      isActive: true,
    },
    select: {
      id: true,
    },
  });

  for (const permission of allPermissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: administratorRole.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId: administratorRole.id,
        permissionId: permission.id,
      },
    });
  }
}

/**
 * Default sign-in for a brand-new install: user name "administrator". The
 * password is never a shared, published one: it is INITIAL_ADMIN_PASSWORD
 * (written into the install's own stack.env by new-install.sh) or, when that
 * is not set, a random one printed once below. Either way it must be changed
 * at first sign-in. Only created when the database has no user accounts yet,
 * so an existing install is untouched.
 */
export const DEFAULT_ADMIN_LOGIN = "administrator";
const INITIAL_ADMIN_PASSWORD_MIN_LENGTH = 12;

function resolveInitialAdminPassword(): { password: string; generated: boolean } {
  const provided = process.env.INITIAL_ADMIN_PASSWORD?.trim() ?? "";
  if (provided.length >= INITIAL_ADMIN_PASSWORD_MIN_LENGTH) {
    return { password: provided, generated: false };
  }
  if (provided.length > 0) {
    console.warn(
      `INITIAL_ADMIN_PASSWORD is shorter than ${INITIAL_ADMIN_PASSWORD_MIN_LENGTH} characters; using a random password instead.`,
    );
  }
  return { password: randomBytes(15).toString("base64url"), generated: true };
}

let createdDefaultAdministrator = false;
let generatedAdministratorPassword: string | null = null;

async function seedAdministrator(): Promise<void> {
  if ((await prisma.user.count()) > 0) {
    return;
  }

  const administratorRole = await prisma.role.findUniqueOrThrow({
    where: {
      organizationId_code: {
        organizationId,
        code: "SYSTEM_ADMINISTRATOR",
      },
    },
  });

  const initial = resolveInitialAdminPassword();

  await prisma.user.create({
    data: {
      id: administratorUserId,
      organizationId,
      email: DEFAULT_ADMIN_LOGIN,
      firstName: "System",
      lastName: "Administrator",
      status: UserAccountStatus.ACTIVE,
      isActive: true,
      passwordHash: hashPassword(initial.password),
      // Install-time password: must be changed at first sign-in.
      mustChangePassword: true,
      roles: {
        create: {
          roleId: administratorRole.id,
          status: RoleAssignmentStatus.ACTIVE,
          effectiveFrom: new Date(),
          reason: "Default administrator created at install.",
        },
      },
    },
  });
  createdDefaultAdministrator = true;
  generatedAdministratorPassword = initial.generated ? initial.password : null;
}

async function seedModuleStatuses(): Promise<void> {
  const modules = [
    ["core", "Core Platform"],
    ["administration", "Administration"],
    ["identity", "Identity and Access"],
    ["people", "Employees"],
    ["payroll", "Payroll"],
    ["notifications", "Notifications"],
    ["audit", "Audit"],
  ] as const;

  for (const [moduleKey, moduleName] of modules) {
    await prisma.moduleStatus.upsert({
      where: {
        moduleKey,
      },
      update: {
        moduleName,
      },
      create: {
        moduleKey,
        moduleName,
      },
    });
  }
}

async function main(): Promise<void> {
  console.log("Seeding Q-NXUS platform foundation...");

  await seedOrganization();
  await seedBusinessUnits();
  await seedLocations();
  await seedReferenceData();
  await seedFeatureControls();
  await seedDomainSettings();
  await seedNumberingSequences();
  await seedPermissions();
  await seedRoles();
  await seedRolePermissions();
  await seedAdministrator();
  await seedModuleStatuses();

  const {
    seedFinancialInstitutions,
    seedBankExportProfiles,
  } = await import("./seed-financial-institutions");
  await seedFinancialInstitutions(prisma);
  const organization = await prisma.organization.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (organization) {
    const {
      seedGeneralDepartment,
      seedBoardDepartmentAndPositions,
    } = await import("./seed-departments");
    await seedGeneralDepartment(prisma, organization.id);
    await seedBoardDepartmentAndPositions(prisma, organization.id);
    await seedBankExportProfiles(prisma, organization.id);
    const { seedGratuityPolicies } = await import("./seed-gratuity-policy");
    await seedGratuityPolicies(prisma, organization.id);
  }

  console.log("Q-NXUS platform foundation seeded successfully.");
  if (createdDefaultAdministrator) {
    console.log(
      generatedAdministratorPassword
        ? `Default administrator created. Sign in as "${DEFAULT_ADMIN_LOGIN}" with this one-time password: ${generatedAdministratorPassword}`
        : `Default administrator created. Sign in as "${DEFAULT_ADMIN_LOGIN}" with the INITIAL_ADMIN_PASSWORD from this install's environment file;`,
    );
    console.log("you will be asked to change the password and name your organisation.");
  } else {
    console.log("User accounts already exist; no default administrator created.");
  }
}

main()
  .catch((error: unknown) => {
    console.error("Q-NXUS seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
