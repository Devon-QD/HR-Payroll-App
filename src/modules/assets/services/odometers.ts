import { prisma } from "@/lib/prisma";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Where each odometer stands now: its latest reading. Also read by the nightly reminders, which run outside the web app. */
export async function loadOdometers(assetIds: readonly string[]): Promise<Map<string, { km: number; on: string }>> {
  if (assetIds.length === 0) return new Map();
  const rows = await prisma.assetOdometerReading.findMany({
    where: { assetId: { in: [...new Set(assetIds)] } },
    orderBy: [{ assetId: "asc" }, { readOn: "desc" }, { km: "desc" }],
    distinct: ["assetId"],
    select: { assetId: true, km: true, readOn: true },
  });
  return new Map(rows.map((row) => [row.assetId, { km: row.km, on: iso(row.readOn) }]));
}
