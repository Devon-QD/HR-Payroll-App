import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { MAX_LIST, pickByName, readAmount, type ListRow } from "@/src/lib/list-grid";
import { draftTitle, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { canSubmitAssetDraft } from "@/src/modules/assets/authz/asset-draft-access";
import { describeIdentifierMatch, findIdentifierMatches } from "@/src/modules/assets/data/find-identifier-matches";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { identifierKey } from "@/src/modules/assets/lib/asset-certainty";
import { ASSET_CONDITIONS, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { categoryTreeOrder, ancestry, effectiveFields, legacyCategoryFor, validateAttributes } from "@/src/modules/assets/lib/asset-fields";
import { suggestedAssetType } from "@/src/modules/assets/lib/asset-registers";
import { parseImportDate } from "@/src/modules/registry/lib/import-register";

const CONDITIONS = ASSET_CONDITIONS.map((value) => ({ id: value as string, label: labelAssetEnum(value) }));

/** What the list suggests as you type. */
export async function loadAssetListChoices(organizationId: string) {
  const [catalogue, locations, departments] = await Promise.all([loadCategoryCatalogue(organizationId), getLocationOptions(organizationId), getDepartmentOptions(organizationId)]);
  return {
    catalogue,
    kinds: categoryTreeOrder(catalogue.nodes)
      .filter((node) => node.isActive)
      .map((node) => ({ id: node.id, name: node.name, label: ancestry(node.id, catalogue.nodes).reverse().map((step) => step.name).join(" › ") })),
    locations: locations.map((l) => ({ id: l.id, label: l.name })),
    departments,
    conditions: CONDITIONS,
  };
}

type Checked = { problems: string[]; payloads: DraftPayload[] };

/** Checks every line against the same rules as entering one asset. */
export async function checkAssetList(access: AssetAccess, rows: readonly ListRow[]): Promise<Checked[]> {
  const { organizationId } = access;
  const { catalogue, kinds, locations, departments, conditions } = await loadAssetListChoices(organizationId);
  const seen = { serialNumber: new Map<string, number>(), assetTag: new Map<string, number>() };
  const WHAT = { serialNumber: "serial number", assetTag: "asset tag" } as const;
  let total = 0;

  const out = rows.map((row, index): Checked => {
    const problems: string[] = [];
    const get = (key: string) => (row[key] ?? "").trim();
    const pick = <T extends { id: string; label: string; name?: string }>(key: string, options: readonly T[], what: string) => {
      if (!get(key)) return null;
      const found = pickByName(options, get(key), what);
      if (!found.ok) problems.push(found.message);
      return found.ok ? found.option : null;
    };
    const kind = pick("kind", kinds, "kind");
    if (!get("kind")) problems.push("Say what kind of asset it is.");
    const location = pick("location", locations, "place");
    const department = pick("department", departments, "department");
    const condition = pick("condition", conditions, "condition");
    if (kind && !get("manufacturer") && !get("modelName")) problems.push("Add the make or the model.");

    const quantity = get("quantity") ? Number(get("quantity")) : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LIST) problems.push(`How many: use a whole number from 1 to ${MAX_LIST}.`);
    else {
      total += quantity;
      if (quantity > 1 && (get("serialNumber") || get("assetTag"))) problems.push("Give each one with a serial number or tag its own line.");
      if (total > MAX_LIST) problems.push(`Send up to ${MAX_LIST} assets at a time.`);
    }
    const cost = get("purchaseCost") ? readAmount(get("purchaseCost")) : "";
    if (cost === null) problems.push(`"${get("purchaseCost")}" is not an amount.`);
    const day = (key: string, label: string) => {
      const value = parseImportDate(get(key));
      if (value === undefined) problems.push(`${label}: "${get(key)}" is not a date. Use DD/MM/YYYY.`);
      return value ?? "";
    };
    const purchaseDate = day("purchaseDate", "Date bought");
    const warrantyEndsOn = day("warrantyEndsOn", "Warranty end");
    for (const field of ["serialNumber", "assetTag"] as const) {
      const key = identifierKey(get(field));
      if (get(field) && !key) problems.push(`"${get(field)}" is not a ${WHAT[field]}. Leave it blank until you have it.`);
      if (!key) continue;
      const earlier = seen[field].get(key);
      if (earlier !== undefined) problems.push(`The same ${WHAT[field]} as line ${earlier + 1}.`);
      else seen[field].set(key, index);
    }

    const payload: DraftPayload = {
      status: "AVAILABLE",
      condition: condition?.id ?? "NEW",
      currencyCode: "TTD",
      manufacturer: get("manufacturer"),
      modelName: get("modelName"),
      ...(get("serialNumber") ? { serialNumber: get("serialNumber") } : {}),
      ...(get("assetTag") ? { assetTag: get("assetTag") } : {}),
      ...(get("supplierName") ? { supplierName: get("supplierName") } : {}),
      ...(cost ? { purchaseCost: cost, purchaseCostCertainty: "KNOWN" } : {}),
      ...(purchaseDate ? { purchaseDate } : {}),
      ...(warrantyEndsOn ? { warrantyEndsOn } : {}),
      ...(location ? { locationId: location.id } : {}),
      ...(department ? { responsibleDepartmentId: department.id } : {}),
    };
    if (kind) {
      const node = catalogue.nodes.find((n) => n.id === kind.id)!;
      Object.assign(payload, { categoryDefinitionId: kind.id, category: legacyCategoryFor(kind.id, catalogue.nodes), assetType: suggestedAssetType(node.code) });
      const own = validateAttributes(effectiveFields(kind.id, catalogue.nodes, catalogue.fields), () => "");
      if (!own.ok) problems.push(`${kind.name} needs more details (${Object.values(own.errors)[0]}). Add it with New asset.`);
      if (!canSubmitAssetDraft(access, payload, catalogue.nodes)) problems.push("You can add assets only to the registers you manage.");
    }
    return { problems, payloads: problems.length ? [] : Array.from({ length: quantity }, () => payload) };
  });

  // On the register already, or in another entry waiting for review.
  const named = out.flatMap((line, index) => (rows[index]!.serialNumber || rows[index]!.assetTag ? [{ line, row: rows[index]! }] : []));
  for (let i = 0; i < named.length; i += 5) {
    await Promise.all(
      named.slice(i, i + 5).map(async ({ line, row }) => {
        const matches = await findIdentifierMatches(organizationId, { serialNumber: row.serialNumber, assetTag: row.assetTag }, access);
        if (matches.length === 0) return;
        line.problems.push(...new Set(matches.map(describeIdentifierMatch)));
        line.payloads = [];
      }),
    );
  }
  return out;
}

/** Sends the list as one batch for a second person to approve. Sent twice, it is entered once. */
export async function submitAssetList(input: { access: AssetAccess; rows: ListRow[]; batchId: string; audit: AuditRequestMetadata }): Promise<{ ok: true; count: number; firstDraftId: string; repeat: boolean; payloads: DraftPayload[] } | { ok: false; message: string }> {
  const { access, batchId } = input;
  const { organizationId } = access;
  const { userId } = access.capabilities;
  return prisma.$transaction(
    async (tx) => {
      await lockAdvisoryXact(tx, "asset-list", organizationId);
      const sent = await tx.recordDraft.findMany({ where: { organizationId, batchId, createdByUserId: userId }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (sent.length > 0) return { ok: true as const, count: sent.length, firstDraftId: sent[0]!.id, repeat: true, payloads: [] };
      const lines = await checkAssetList(access, input.rows);
      if (lines.some((line) => line.problems.length > 0)) return { ok: false as const, message: "Something changed since the list was checked. Check it again." };
      const payloads = lines.flatMap((line) => line.payloads);
      const at = Date.now();
      await tx.recordDraft.createMany({
        data: payloads.map((payload, i) => ({
          organizationId,
          kind: "ASSET" as const,
          title: draftTitle("ASSET", payload),
          payload: payload as Prisma.InputJsonValue,
          createdByUserId: userId,
          batchId,
          batchName: "a list",
          // Keeps the order of the list.
          createdAt: new Date(at + i),
        })),
      });
      const first = await tx.recordDraft.findFirstOrThrow({ where: { organizationId, batchId }, orderBy: { createdAt: "asc" }, select: { id: true } });
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "assets",
        action: "IMPORT_DRAFTS",
        entityType: "RecordDraft",
        entityId: first.id,
        description: `Sent a list of ${payloads.length} ${payloads.length === 1 ? "asset" : "assets"} for review.`,
        newValues: { batchId, count: payloads.length },
        ...input.audit,
      });
      return { ok: true as const, count: payloads.length, firstDraftId: first.id, repeat: false, payloads };
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}
