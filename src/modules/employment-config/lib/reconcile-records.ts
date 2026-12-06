/**
 * Read-only reconciliation of employment records against contracts, used after
 * the employment-configuration migration and on demand. It reports; it never
 * changes data.
 */

export type ReconcileContract = {
  id: string;
  organizationId: string;
  employeeId: string;
  contractType: string;
  hasEndDate: boolean;
};

export type ReconcileRecord = {
  id: string;
  organizationId: string;
  employeeId: string;
  contractId: string | null;
  modelCode: string;
  modelKind: "CONTRACT" | "CONCURRENT";
  internalReference: string;
  substantiveRecordId: string | null;
  status: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  classificationSource: string;
};

export type ReconcileSequence = {
  organizationId: string;
  currentNumber: number;
};

export type ReconcileIssue = {
  code:
    | "CONTRACT_WITHOUT_RECORD"
    | "DUPLICATE_CONTRACT_RECORD"
    | "RECORD_CONTRACT_MISSING"
    | "RECORD_EMPLOYEE_MISMATCH"
    | "DUPLICATE_REFERENCE"
    | "SEQUENCE_BEHIND"
    | "CONCURRENT_WITHOUT_SUBSTANTIVE"
    | "CONCURRENT_WITH_CONTRACT";
  id: string;
  detail: string;
};

export type ReconcileReport = {
  ok: boolean;
  contractCount: number;
  recordCount: number;
  issues: ReconcileIssue[];
  /** Records waiting for an administrator to confirm the model, by reason. */
  reviewByReason: Array<{ reason: string; count: number }>;
  /** Contract type → model code counts for migrated records. */
  mapping: Array<{ contractType: string; modelCode: string; count: number }>;
};

function referenceNumber(reference: string): number | null {
  const match = /(\d+)$/.exec(reference);
  return match ? Number(match[1]) : null;
}

export function reconcileEmploymentRecords(input: {
  contracts: ReconcileContract[];
  records: ReconcileRecord[];
  sequences: ReconcileSequence[];
}): ReconcileReport {
  const issues: ReconcileIssue[] = [];
  const contractsById = new Map(input.contracts.map((contract) => [contract.id, contract]));
  const recordsById = new Map(input.records.map((record) => [record.id, record]));
  const recordsByContract = new Map<string, ReconcileRecord[]>();

  for (const record of input.records) {
    if (!record.contractId) continue;
    const list = recordsByContract.get(record.contractId) ?? [];
    list.push(record);
    recordsByContract.set(record.contractId, list);
  }

  for (const contract of input.contracts) {
    const records = recordsByContract.get(contract.id) ?? [];
    if (records.length === 0) {
      issues.push({ code: "CONTRACT_WITHOUT_RECORD", id: contract.id, detail: `Contract (${contract.contractType}) has no employment record.` });
    } else if (records.length > 1) {
      issues.push({ code: "DUPLICATE_CONTRACT_RECORD", id: contract.id, detail: `Contract has ${records.length} employment records: ${records.map((record) => record.internalReference).join(", ")}.` });
    }
  }

  const references = new Map<string, string[]>();
  const highest = new Map<string, number>();
  const mapping = new Map<string, number>();

  for (const record of input.records) {
    const key = `${record.organizationId}\u0000${record.internalReference}`;
    references.set(key, [...(references.get(key) ?? []), record.id]);
    const number = referenceNumber(record.internalReference);
    if (number !== null) highest.set(record.organizationId, Math.max(highest.get(record.organizationId) ?? 0, number));

    if (record.modelKind === "CONCURRENT") {
      if (record.contractId) {
        issues.push({ code: "CONCURRENT_WITH_CONTRACT", id: record.id, detail: `${record.internalReference} is an acting appointment but points at a contract.` });
      }
      const substantive = record.substantiveRecordId ? recordsById.get(record.substantiveRecordId) : undefined;
      if (!substantive || substantive.employeeId !== record.employeeId) {
        issues.push({ code: "CONCURRENT_WITHOUT_SUBSTANTIVE", id: record.id, detail: `${record.internalReference} has no substantive record for the same employee.` });
      }
      continue;
    }

    if (!record.contractId) continue;
    const contract = contractsById.get(record.contractId);
    if (!contract) {
      issues.push({ code: "RECORD_CONTRACT_MISSING", id: record.id, detail: `${record.internalReference} points at a contract that does not exist.` });
      continue;
    }
    if (contract.employeeId !== record.employeeId || contract.organizationId !== record.organizationId) {
      issues.push({ code: "RECORD_EMPLOYEE_MISMATCH", id: record.id, detail: `${record.internalReference} belongs to a different employee or organisation than its contract.` });
    }
    if (record.classificationSource === "MIGRATION_INFERRED") {
      const key = `${contract.contractType}\u0000${record.modelCode}`;
      mapping.set(key, (mapping.get(key) ?? 0) + 1);
    }
  }

  for (const [key, ids] of references) {
    if (ids.length > 1) {
      issues.push({ code: "DUPLICATE_REFERENCE", id: ids.join(","), detail: `Reference ${key.split("\u0000")[1]} is used by ${ids.length} records.` });
    }
  }

  for (const [organizationId, max] of highest) {
    const sequence = input.sequences.find((entry) => entry.organizationId === organizationId);
    if (!sequence || sequence.currentNumber < max) {
      issues.push({ code: "SEQUENCE_BEHIND", id: organizationId, detail: `Reference counter is at ${sequence?.currentNumber ?? "none"} but ER-${String(max).padStart(6, "0")} exists; the next reference could collide.` });
    }
  }

  const reviewCounts = new Map<string, number>();
  for (const record of input.records) {
    if (!record.needsReview) continue;
    const reason = record.reviewReason ?? "No reason recorded";
    reviewCounts.set(reason, (reviewCounts.get(reason) ?? 0) + 1);
  }

  return {
    ok: issues.length === 0,
    contractCount: input.contracts.length,
    recordCount: input.records.length,
    issues,
    reviewByReason: [...reviewCounts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    mapping: [...mapping]
      .map(([key, count]) => {
        const [contractType, modelCode] = key.split("\u0000");
        return { contractType, modelCode, count };
      })
      .sort((a, b) => a.contractType.localeCompare(b.contractType)),
  };
}
