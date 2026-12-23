import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  resolveDatabasePoolConfig,
  resolveDatabaseTransactionOptions,
} from "@/src/lib/database-pool-config";
import { hideDeletedEmployees } from "@/src/lib/prisma-soft-delete";
import { withIdentityEncryption } from "@/src/lib/prisma-identity-encryption";
import {
  cachedUserOrganization,
  withAuditOrganization,
  type AuditOrganizationLookups,
} from "@/src/lib/audit-organization";

/**
 * The type Prisma builds a transaction from, by its own name: the defaults of
 * plain PrismaClient change between versions. When the two differ, every place
 * that takes either makes the type checker compare all models in full, which
 * needs more memory than a build has.
 */
type AppPrismaClient = Prisma.DefaultPrismaClient;

const globalForPrisma = globalThis as unknown as {
  prisma: AppPrismaClient | undefined;
  prismaClientCtor: typeof PrismaClient | undefined;
  prismaSchemaCanary: string | undefined;
};

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not configured. Add it to the project .env file.",
  );
}

if (process.env.NODE_ENV === "production") {
  const url = connectionString.toLowerCase();
  const sslOk =
    url.includes("sslmode=require") ||
    url.includes("sslmode=verify-full") ||
    url.includes("sslmode=verify-ca") ||
    url.includes("ssl=true");
  if (!sslOk && process.env.DATABASE_SSL_ALLOW_INSECURE !== "true") {
    throw new Error(
      "Production DATABASE_URL must enable TLS (e.g. sslmode=require). Set DATABASE_SSL_ALLOW_INSECURE=true only as an explicit escape hatch.",
    );
  }
}

const adapter = new PrismaPg({
  connectionString,
  ...resolveDatabasePoolConfig(),
});

/**
 * Bump when generated models gain fields that older HMR-cached clients lack.
 * Identity statutory fields on Employee (nisNumber / birNumber / idType / idNumber).
 * Employee-file attachment versioning (storedFileId current-pointer).
 */
const PRISMA_SCHEMA_CANARY = [
  Prisma.EmployeeScalarFieldEnum.nisNumber,
  Prisma.EmployeeScalarFieldEnum.birNumber,
  Prisma.EmployeeScalarFieldEnum.idType,
  Prisma.EmployeeScalarFieldEnum.idNumber,
  Prisma.PositionJobDescriptionScalarFieldEnum.subDepartment,
  Prisma.PositionJobDescriptionScalarFieldEnum.workingConditions,
  Prisma.PositionScalarFieldEnum.subDepartmentId,
  Prisma.PositionScalarFieldEnum.headOfDepartmentPositionId,
  Prisma.EmploymentContractScalarFieldEnum.jobDescriptionId,
  Prisma.UserRoleScalarFieldEnum.createdAt,
  Prisma.EmployeeFileChecklistItemScalarFieldEnum.storedFileId,
  Prisma.EmployeeScalarFieldEnum.deletedAt,
  Prisma.EmployeeCredentialScalarFieldEnum.storedFileId,
  Prisma.EmployeeQualificationDocumentScalarFieldEnum.storedFileId,
  Prisma.EmailDeliveryScalarFieldEnum.organizationId,
].join("|");

/** Passes on Next.js control-flow errors (redirect, dynamic bail-out); swallows the rest. */
async function rethrowFrameworkSignal(error: unknown): Promise<void> {
  let rethrow: ((value: unknown) => void) | null = null;
  try {
    rethrow = (await import("next/navigation")).unstable_rethrow;
  } catch {
    return; // Outside Next.js (scripts): nothing to pass on.
  }
  rethrow(error);
}

function auditOrganizationLookups(
  loadUserOrganization: (userId: string) => Promise<string | null>,
): AuditOrganizationLookups {
  return {
    userOrganization: cachedUserOrganization(async (userId) => {
      try {
        return await loadUserOrganization(userId);
      } catch {
        return null;
      }
    }),
    sessionOrganization: async () => {
      try {
        // Imported when needed: organization-scope itself imports this file.
        const { getSessionOrganizationId } = await import(
          "@/src/modules/auth/lib/organization-scope"
        );
        return await getSessionOrganizationId();
      } catch (error) {
        await rethrowFrameworkSignal(error);
        return null; // Scripts and background jobs have no session.
      }
    },
  };
}

function createPrismaClient(): AppPrismaClient {
  const client = new PrismaClient({
    adapter,
    transactionOptions: resolveDatabaseTransactionOptions(),
    log:
      process.env.NODE_ENV !== "development"
        ? ["error"]
        : process.env.PRISMA_LOG_QUERIES === "true"
          ? ["query", "error", "warn"]
          : ["error", "warn"],
  });
  // Every new audit entry carries its organisation: when a write names only
  // the user (or nobody), the user's or the session's organisation is added.
  const auditLookups = auditOrganizationLookups(async (userId) => {
    const user = await client.user.findUnique({
      where: { id: userId },
      select: { organizationId: true },
    });
    return user?.organizationId ?? null;
  });
  // Deleted people (added in error) are hidden from every Employee read.
  // The extended client keeps the PrismaClient surface; only Employee reads
  // gain `deletedAt: null`, so the cast is safe.
  // Audit writes keep their shape; only a missing organisation is added.
  // NIS, BIR and ID numbers are encrypted on every write and decrypted on
  // every result (src/lib/prisma-identity-encryption.ts). Innermost, so the
  // other extensions and all callers only ever see plain numbers.
  return withIdentityEncryption(client).$extends({
    query: {
      employee: {
        $allOperations({ operation, args, query }) {
          return query(hideDeletedEmployees(operation, args));
        },
      },
      auditEvent: {
        async create({ args, query }) {
          return query({
            ...args,
            data: await withAuditOrganization(args.data, auditLookups),
          });
        },
        async createMany({ args, query }) {
          const data = Array.isArray(args.data)
            ? await Promise.all(
                args.data.map((row) => withAuditOrganization(row, auditLookups)),
              )
            : await withAuditOrganization(args.data, auditLookups);
          return query({ ...args, data });
        },
      },
    },
  }) as unknown as AppPrismaClient;
}

/**
 * After `prisma generate` adds models or fields, Next.js HMR can keep a stale
 * PrismaClient on globalThis. Recreate when required accessors are absent,
 * the generated class was replaced, or the schema canary changed.
 */
function hasExpectedDelegates(client: AppPrismaClient): boolean {
  return (
    typeof client.organization !== "undefined" &&
    typeof client.organizationHoliday !== "undefined" &&
    typeof client.employeeFileChecklistItem !== "undefined" &&
    typeof client.employeeFileUpdateRequest !== "undefined"
  );
}

const cached = globalForPrisma.prisma;
// Production bundles carry separate copies of this module (pages, route
// handlers, instrumentation), each with its own PrismaClient class; without
// sharing via globalThis every copy opens its own DATABASE_POOL_MAX pool.
const canReuseCachedClient =
  Boolean(cached) &&
  globalForPrisma.prismaSchemaCanary === PRISMA_SCHEMA_CANARY &&
  (process.env.NODE_ENV === "production" ||
    (globalForPrisma.prismaClientCtor === PrismaClient &&
      hasExpectedDelegates(cached!)));

export const prisma = canReuseCachedClient ? cached! : createPrismaClient();

globalForPrisma.prisma = prisma;
globalForPrisma.prismaClientCtor = PrismaClient;
globalForPrisma.prismaSchemaCanary = PRISMA_SCHEMA_CANARY;
