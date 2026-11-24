/**
 * Amendment chains sometimes keep the prior row for the same start/end dates
 * (e.g. attaching a job description). Hide shadowed predecessors and any other
 * exact-period duplicates so history never shows the same employment period twice.
 */
export function collapseSamePeriodContractHistory<
  T extends {
    id: string;
    sourceContractId: string | null;
    startDate: string;
    endDate: string | null;
    isCurrent?: boolean;
    status?: string;
    createdAt?: string;
  },
>(contracts: T[]): T[] {
  if (contracts.length <= 1) {
    return contracts;
  }

  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  const hiddenIds = new Set<string>();

  for (const contract of contracts) {
    if (!contract.sourceContractId) {
      continue;
    }

    const source = byId.get(contract.sourceContractId);
    if (!source) {
      continue;
    }

    if (
      source.startDate === contract.startDate &&
      source.endDate === contract.endDate
    ) {
      hiddenIds.add(source.id);
    }
  }

  const visible = contracts.filter((contract) => !hiddenIds.has(contract.id));
  const byPeriod = new Map<string, T[]>();

  for (const contract of visible) {
    const key = `${contract.startDate}|${contract.endDate ?? ""}`;
    const group = byPeriod.get(key) ?? [];
    group.push(contract);
    byPeriod.set(key, group);
  }

  const keepIds = new Set<string>();

  for (const group of byPeriod.values()) {
    if (group.length === 1) {
      keepIds.add(group[0].id);
      continue;
    }

    const winner = [...group].sort((left, right) => {
      const leftLive =
        left.isCurrent && left.status === "ACTIVE" ? 1 : 0;
      const rightLive =
        right.isCurrent && right.status === "ACTIVE" ? 1 : 0;
      if (rightLive !== leftLive) {
        return rightLive - leftLive;
      }

      const leftActive = left.status === "ACTIVE" ? 1 : 0;
      const rightActive = right.status === "ACTIVE" ? 1 : 0;
      if (rightActive !== leftActive) {
        return rightActive - leftActive;
      }

      return (right.createdAt ?? "").localeCompare(left.createdAt ?? "");
    })[0];

    keepIds.add(winner.id);
  }

  return visible.filter((contract) => keepIds.has(contract.id));
}
