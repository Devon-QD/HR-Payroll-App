/** The register shown by place, person or department. Pure. */
export const ASSET_GROUP_BYS = ["place", "person", "department"] as const;
export type AssetGroupBy = (typeof ASSET_GROUP_BYS)[number];

export const ASSET_GROUP_BY_LABELS: Record<AssetGroupBy, string> = { place: "Place", person: "Person", department: "Department" };

const NONE: Record<AssetGroupBy, string> = { place: "No place recorded", person: "Not with anyone", department: "No department yet" };

export function parseAssetGroupBy(value: string | undefined): AssetGroupBy | null {
  return (ASSET_GROUP_BYS as readonly string[]).includes(value ?? "") ? (value as AssetGroupBy) : null;
}

export type AssetGroup<T> = { key: string; label: string; rows: T[] };

/** Every row lands in exactly one group, so the groups add up to the register. The unset group comes last. */
export function groupAssets<T>(rows: readonly T[], by: AssetGroupBy, groupOf: (row: T) => { key: string; label: string } | null): AssetGroup<T>[] {
  const groups = new Map<string, AssetGroup<T>>();
  for (const row of rows) {
    const { key, label } = groupOf(row) ?? { key: "none", label: NONE[by] };
    const group = groups.get(key) ?? { key, label, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Number(a.key === "none") - Number(b.key === "none") || a.label.localeCompare(b.label));
}
