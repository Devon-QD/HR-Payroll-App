import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { canonicalName, mergeSpellings, tidyName, type KnownName } from "@/src/modules/assets/lib/model-names";

export type ModelNameOptions = {
  makes: KnownName[];
  /** Each with the make most recorded beside it. */
  models: KnownName[];
};

type Reader = Pick<Prisma.TransactionClient, "asset">;

/**
 * Every make and model on the register (archived machines too: their names
 * are still the organisation's names), each spelling folded into one.
 */
export async function getModelNameOptions(organizationId: string, db: Reader = prisma): Promise<ModelNameOptions> {
  const rows = await db.asset.groupBy({
    by: ["manufacturer", "modelName"],
    where: { organizationId, OR: [{ manufacturer: { not: null } }, { modelName: { not: null } }] },
    _count: { _all: true },
  });
  const makes = mergeSpellings(rows.map((r) => ({ name: r.manufacturer, count: r._count._all }))).map(({ name, count }) => ({ name, count }));
  const models = mergeSpellings(rows.map((r) => ({ name: r.modelName, manufacturer: r.manufacturer, count: r._count._all })));
  return { makes, models };
}

/**
 * The make and model to save for a new or edited asset: the register's own
 * spelling when the typed one is the same name, otherwise the typed one tidied.
 * The make is settled first, so the model is matched within it.
 */
export async function settleModelNames(
  organizationId: string,
  typed: { manufacturer: string | null; modelName: string | null },
  db: Reader = prisma,
): Promise<{ manufacturer: string | null; modelName: string | null }> {
  if (!tidyName(typed.manufacturer) && !tidyName(typed.modelName)) return { manufacturer: null, modelName: null };
  const options = await getModelNameOptions(organizationId, db);
  const manufacturer = canonicalName(typed.manufacturer, options.makes);
  return { manufacturer, modelName: canonicalName(typed.modelName, options.models, manufacturer) };
}
