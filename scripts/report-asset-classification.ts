/**
 * Asset platform slice 1e — dry-run report (design §8). READ-ONLY: prints,
 * per organisation, what the classification wizard would propose. It writes
 * nothing; officers confirm in Assets › Classify records.
 *
 * Run: npm run report:asset-classification
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import {
  proposeCategory,
  proposeDepartment,
  proposeLocationKind,
} from "../src/modules/assets/lib/asset-classification";

async function main() {
  const organizations = await prisma.organization.findMany({ select: { id: true, name: true } });
  for (const org of organizations) {
    const [nodes, assets, departments, locations] = await Promise.all([
      prisma.assetCategoryDefinition.findMany({
        where: { organizationId: org.id },
        select: {
          id: true,
          code: true,
          name: true,
          parentId: true,
          managementGroupId: true,
          legacyCategory: true,
          isActive: true,
          sortOrder: true,
        },
      }),
      prisma.asset.findMany({
        where: { organizationId: org.id, archivedAt: null },
        select: {
          category: true,
          assetType: true,
          categoryDefinitionId: true,
          responsibleDepartmentId: true,
          assignedEmployee: { select: { departmentId: true } },
        },
      }),
      prisma.department.findMany({ where: { organizationId: org.id, isActive: true }, select: { id: true } }),
      prisma.location.findMany({
        where: { organizationId: org.id, status: "ACTIVE" },
        select: { kind: true, parentId: true, locationType: true },
      }),
    ]);
    if (assets.length === 0 && locations.length === 0) continue;
    const active = new Set(departments.map((d) => d.id));

    const noCategory = assets.filter((a) => a.categoryDefinitionId === null);
    const proposals = noCategory.map((a) => proposeCategory(a, nodes));
    const noDepartment = assets.filter((a) => a.responsibleDepartmentId === null);
    const proposedDepartment = noDepartment.filter((a) => {
      const id = proposeDepartment(a.assignedEmployee);
      return id !== null && active.has(id);
    });
    const unkinded = locations.filter((l) => l.kind === null);

    console.log(`\n${org.name}`);
    console.log(`  Assets (not archived): ${assets.length}`);
    console.log(
      `  Category: ${noCategory.length} without one — ${proposals.filter((p) => p?.confidence === "LIKELY").length} likely, ` +
        `${proposals.filter((p) => p?.confidence === "REVIEW").length} for review, ${proposals.filter((p) => p === null).length} with no category set up`,
    );
    console.log(
      `  Responsible department: ${noDepartment.length} without one — ${proposedDepartment.length} proposed from the holder, ` +
        `${noDepartment.length - proposedDepartment.length} for a decision`,
    );
    console.log(
      `  Locations (active): ${locations.length} — ${unkinded.length} without a type ` +
        `(${unkinded.filter((l) => proposeLocationKind(l.locationType) !== null).length} with a proposal), ` +
        `${locations.filter((l) => l.parentId === null).length} at top level`,
    );
  }
  console.log("\nNothing was written.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
