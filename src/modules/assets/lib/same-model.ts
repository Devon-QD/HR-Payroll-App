import { normalizeModel } from "@/src/modules/inventory/lib/fits";

type ModelFacts = { manufacturer: string | null; modelName: string | null };

/**
 * Two assets are the same model when their model names match (case, spacing
 * and punctuation ignored, as toner fits match) and their makers don't
 * disagree: a blank maker on either side still counts.
 */
export function sameModel(a: ModelFacts, b: ModelFacts): boolean {
  const model = normalizeModel(a.modelName);
  if (!model || model !== normalizeModel(b.modelName)) return false;
  const ma = normalizeModel(a.manufacturer);
  const mb = normalizeModel(b.manufacturer);
  return !ma || !mb || ma === mb;
}
