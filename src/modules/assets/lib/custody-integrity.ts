/**
 * Custody integrity checks for AssetAssignment / kit invariants (A1-02).
 * One open assignment (returnedAt null) per asset; xor custodian; one-level kits.
 */

export type OpenAssignmentRow = {
  id: string;
  assetId: string;
  assetNumber?: string | null;
  employeeId: string | null;
  locationId: string | null;
};

export type KitAssetRow = {
  id: string;
  assetNumber: string;
  parentAssetId: string | null;
};

export type CustodyIntegrityIssue = {
  code:
    | "MULTIPLE_OPEN_ASSIGNMENTS"
    | "OPEN_ASSIGNMENT_BOTH_CUSTODIANS"
    | "OPEN_ASSIGNMENT_NO_CUSTODIAN"
    | "KIT_NESTING_DEPTH";
  assetId: string;
  assetNumber?: string | null;
  detail: string;
  relatedIds?: string[];
};

export type CustodyIntegrityReport = {
  ok: boolean;
  issueCount: number;
  issues: CustodyIntegrityIssue[];
};

/** Assets with more than one open (returnedAt null) assignment. */
export function findMultipleOpenAssignments(
  rows: OpenAssignmentRow[],
): CustodyIntegrityIssue[] {
  const byAsset = new Map<string, OpenAssignmentRow[]>();
  for (const row of rows) {
    const list = byAsset.get(row.assetId) ?? [];
    list.push(row);
    byAsset.set(row.assetId, list);
  }

  const issues: CustodyIntegrityIssue[] = [];
  for (const [assetId, list] of byAsset) {
    if (list.length < 2) continue;
    issues.push({
      code: "MULTIPLE_OPEN_ASSIGNMENTS",
      assetId,
      assetNumber: list[0]?.assetNumber ?? null,
      detail: `${list.length} open assignments; expected at most one.`,
      relatedIds: list.map((row) => row.id),
    });
  }
  return issues;
}

/** Open rows must have employee xor location (not both, not neither). */
export function findOpenAssignmentCustodianXorIssues(
  rows: OpenAssignmentRow[],
): CustodyIntegrityIssue[] {
  const issues: CustodyIntegrityIssue[] = [];
  for (const row of rows) {
    const hasEmployee = Boolean(row.employeeId);
    const hasLocation = Boolean(row.locationId);
    if (hasEmployee && hasLocation) {
      issues.push({
        code: "OPEN_ASSIGNMENT_BOTH_CUSTODIANS",
        assetId: row.assetId,
        assetNumber: row.assetNumber ?? null,
        detail: `Open assignment ${row.id} has both employee and location.`,
        relatedIds: [row.id],
      });
    } else if (!hasEmployee && !hasLocation) {
      issues.push({
        code: "OPEN_ASSIGNMENT_NO_CUSTODIAN",
        assetId: row.assetId,
        assetNumber: row.assetNumber ?? null,
        detail: `Open assignment ${row.id} has neither employee nor location.`,
        relatedIds: [row.id],
      });
    }
  }
  return issues;
}

/**
 * One-level kits only: a child must not itself be a parent of another asset,
 * and a child must not have a grandparent (parent also paired).
 */
export function findKitNestingIssues(
  assets: KitAssetRow[],
): CustodyIntegrityIssue[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const issues: CustodyIntegrityIssue[] = [];
  const seen = new Set<string>();

  for (const asset of assets) {
    if (!asset.parentAssetId) continue;
    const parent = byId.get(asset.parentAssetId);
    if (parent?.parentAssetId) {
      const key = `grandparent:${asset.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        issues.push({
          code: "KIT_NESTING_DEPTH",
          assetId: asset.id,
          assetNumber: asset.assetNumber,
          detail: `${asset.assetNumber} is paired under ${parent.assetNumber}, which is itself paired (kits are one level).`,
          relatedIds: [asset.parentAssetId, parent.parentAssetId],
        });
      }
    }

    const hasChildren = assets.some(
      (other) => other.parentAssetId === asset.id,
    );
    if (hasChildren) {
      const key = `child-parent:${asset.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        issues.push({
          code: "KIT_NESTING_DEPTH",
          assetId: asset.id,
          assetNumber: asset.assetNumber,
          detail: `${asset.assetNumber} is both a paired child and a parent of other assets.`,
          relatedIds: [asset.parentAssetId],
        });
      }
    }
  }

  return issues;
}

export function buildCustodyIntegrityReport(input: {
  openAssignments: OpenAssignmentRow[];
  kitAssets: KitAssetRow[];
}): CustodyIntegrityReport {
  const issues = [
    ...findMultipleOpenAssignments(input.openAssignments),
    ...findOpenAssignmentCustodianXorIssues(input.openAssignments),
    ...findKitNestingIssues(input.kitAssets),
  ];
  return {
    ok: issues.length === 0,
    issueCount: issues.length,
    issues,
  };
}

export type CustodyIntegrityClient = {
  assetAssignment: {
    findMany: (args: {
      where: { returnedAt: null };
      select: {
        id: true;
        assetId: true;
        employeeId: true;
        locationId: true;
        asset: { select: { assetNumber: true } };
      };
    }) => Promise<
      Array<{
        id: string;
        assetId: string;
        employeeId: string | null;
        locationId: string | null;
        asset: { assetNumber: string };
      }>
    >;
  };
  asset: {
    findMany: (args: {
      where: { archivedAt: null };
      select: { id: true; assetNumber: true; parentAssetId: true };
    }) => Promise<KitAssetRow[]>;
  };
};

/**
 * Load live rows and evaluate custody / kit integrity.
 * Narrow Prisma client surface so Vitest can fake it without a DB.
 */
export async function checkCustodyIntegrity(
  db: CustodyIntegrityClient,
): Promise<CustodyIntegrityReport> {
  const [openRows, kitAssets] = await Promise.all([
    db.assetAssignment.findMany({
      where: { returnedAt: null },
      select: {
        id: true,
        assetId: true,
        employeeId: true,
        locationId: true,
        asset: { select: { assetNumber: true } },
      },
    }),
    db.asset.findMany({
      where: { archivedAt: null },
      select: { id: true, assetNumber: true, parentAssetId: true },
    }),
  ]);

  const openAssignments: OpenAssignmentRow[] = openRows.map((row) => ({
    id: row.id,
    assetId: row.assetId,
    assetNumber: row.asset.assetNumber,
    employeeId: row.employeeId,
    locationId: row.locationId,
  }));

  return buildCustodyIntegrityReport({ openAssignments, kitAssets });
}
