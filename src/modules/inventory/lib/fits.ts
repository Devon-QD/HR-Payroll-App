/**
 * Which machines an item fits (toner for a printer, a filter for a pump).
 * A rule names one asset, or a model: every asset of that model, now and
 * later, picks the item up. Manufacturer is optional on a model rule.
 */

export type FitRule = { assetId: string | null; manufacturer: string | null; modelName: string | null };
export type FitAsset = { id: string; manufacturer: string | null; modelName: string | null };

/** Case, spacing and punctuation don't matter: "LaserJet Pro 4301" = "laserjet-pro 4301". */
export function normalizeModel(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function ruleFitsAsset(rule: FitRule, asset: FitAsset): boolean {
  if (rule.assetId) return rule.assetId === asset.id;
  const model = normalizeModel(rule.modelName);
  if (!model || model !== normalizeModel(asset.modelName)) return false;
  const maker = normalizeModel(rule.manufacturer);
  return !maker || maker === normalizeModel(asset.manufacturer);
}

/** "HP LaserJet Pro 4301" or "every LaserJet Pro 4301". */
export function modelLabel(manufacturer: string | null, modelName: string | null): string {
  return [manufacturer, modelName].filter((v) => v && v.trim()).join(" ");
}

/** Distinct manufacturer + model pairs from the asset register, for the "every printer of a model" choice. */
export function distinctModels(assets: { manufacturer: string | null; modelName: string | null }[]): { manufacturer: string | null; modelName: string; count: number }[] {
  const byKey = new Map<string, { manufacturer: string | null; modelName: string; count: number }>();
  for (const a of assets) {
    if (!a.modelName?.trim()) continue;
    const key = `${normalizeModel(a.manufacturer)}|${normalizeModel(a.modelName)}`;
    const cur = byKey.get(key);
    if (cur) cur.count += 1;
    else byKey.set(key, { manufacturer: a.manufacturer?.trim() || null, modelName: a.modelName.trim(), count: 1 });
  }
  return [...byKey.values()].sort((x, y) => modelLabel(x.manufacturer, x.modelName).localeCompare(modelLabel(y.manufacturer, y.modelName)));
}
