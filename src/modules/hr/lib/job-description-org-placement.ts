import { formatReportingLineLabel } from "@/src/modules/hr/lib/job-description-document";

export type PositionReportingEdge = {
  id: string;
  reportsToPositionId: string | null;
};

export type JobDescriptionOrgPlacementInput = {
  positionId: string;
  departmentId: string;
  subDepartmentId: string | null;
  reportsToPositionId: string | null;
  headOfDepartmentPositionId: string | null;
  supervisedPositionIds: string[];
};

export type JobDescriptionOrgNarrativeSnapshot = {
  reportsTo: string | null;
  headOfDepartment: string | null;
  subDepartment: string | null;
  supervisoryResponsibility: string | null;
};

export class JobDescriptionOrgPlacementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobDescriptionOrgPlacementError";
  }
}

export function wouldCreateCircularHierarchyInGraph(
  positionId: string,
  reportsToById: Map<string, string | null>,
): boolean {
  const visited = new Set<string>();
  let currentId = reportsToById.get(positionId) ?? null;

  while (currentId) {
    if (currentId === positionId) {
      return true;
    }

    if (visited.has(currentId)) {
      return true;
    }

    visited.add(currentId);
    currentId = reportsToById.get(currentId) ?? null;
  }

  return false;
}

export function proposeReportingLinesForOrgPlacement(input: {
  positionId: string;
  reportsToPositionId: string | null;
  supervisedPositionIds: string[];
  current: PositionReportingEdge[];
}): { ok: true; next: Map<string, string | null> } | { ok: false; message: string } {
  const ids = new Set(input.current.map((position) => position.id));

  if (!ids.has(input.positionId)) {
    return {
      ok: false,
      message: "The position no longer exists.",
    };
  }

  if (input.reportsToPositionId === input.positionId) {
    return {
      ok: false,
      message: "A position cannot report to itself.",
    };
  }

  if (input.reportsToPositionId && !ids.has(input.reportsToPositionId)) {
    return {
      ok: false,
      message: "The selected reporting position is invalid.",
    };
  }

  const supervised = [...new Set(input.supervisedPositionIds)];

  for (const id of supervised) {
    if (id === input.positionId) {
      return {
        ok: false,
        message: "A position cannot supervise itself.",
      };
    }

    if (!ids.has(id)) {
      return {
        ok: false,
        message: "A selected supervised position is invalid.",
      };
    }
  }

  const currentReportsTo =
    input.current.find((position) => position.id === input.positionId)
      ?.reportsToPositionId ?? null;
  const next = new Map(
    input.current.map((position) => [position.id, position.reportsToPositionId]),
  );

  next.set(input.positionId, input.reportsToPositionId);

  const supervisedSet = new Set(supervised);
  const previousDirectReports = input.current
    .filter((position) => position.reportsToPositionId === input.positionId)
    .map((position) => position.id);

  for (const id of previousDirectReports) {
    if (supervisedSet.has(id)) {
      continue;
    }

    let fallback = input.reportsToPositionId;

    if (fallback === id) {
      fallback = currentReportsTo === id ? null : currentReportsTo;
    }

    next.set(id, fallback);
  }

  for (const id of supervised) {
    next.set(id, input.positionId);
  }

  const affectedIds = new Set([input.positionId, ...supervised, ...previousDirectReports]);

  for (const id of affectedIds) {
    if (wouldCreateCircularHierarchyInGraph(id, next)) {
      return {
        ok: false,
        message:
          "This reporting relationship would create a circular organizational structure.",
      };
    }
  }

  return { ok: true, next };
}

export function normalizeSubDepartmentId(
  departmentId: string,
  subDepartmentId: string | null,
): string | null {
  if (!subDepartmentId || subDepartmentId === departmentId) {
    return null;
  }

  return subDepartmentId;
}

export function snapshotOrgNarrative(input: {
  departmentName: string;
  subDepartmentName: string | null;
  reportsToTitle: string | null;
  reportsToDepartmentName: string | null;
  headOfDepartmentTitle: string | null;
  headOfDepartmentDepartmentName: string | null;
  supervisedTitles: string[];
}): JobDescriptionOrgNarrativeSnapshot {
  const reportsTo = input.reportsToTitle
    ? formatReportingLineLabel(
        input.reportsToTitle,
        input.reportsToDepartmentName,
      )
    : null;
  const headOfDepartment = input.headOfDepartmentTitle
    ? formatReportingLineLabel(
        input.headOfDepartmentTitle,
        input.headOfDepartmentDepartmentName,
      )
    : reportsTo;
  const subDepartmentName = input.subDepartmentName?.trim() ?? "";
  const subDepartment =
    subDepartmentName &&
    subDepartmentName.toLowerCase() !== input.departmentName.trim().toLowerCase()
      ? subDepartmentName
      : null;

  return {
    reportsTo,
    headOfDepartment,
    subDepartment,
    supervisoryResponsibility:
      input.supervisedTitles.length > 0
        ? input.supervisedTitles.join("\n")
        : null,
  };
}
