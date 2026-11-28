import { getStatutoryRemittanceReport } from "@/src/modules/payroll/data/get-statutory-remittance";
import {
  getStatutoryRemittanceLedger,
  type StatutoryRemittanceLedger,
} from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import { buildRemittanceKitFrame } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { getEmployeeNisDetailReport } from "@/src/modules/reports/data/get-employee-nis-detail-report";
import type { StatutoryRemittanceReport } from "@/src/modules/payroll/data/get-statutory-remittance";
import type { EmployeeNisDetailReport } from "@/src/modules/reports/data/get-employee-nis-detail-report";
import type { RemittanceKitFrame } from "@/src/modules/payroll/lib/statutory-remittance-kit";

export type StatutoryRemittanceKit = {
  selectedPeriodKey: string;
  periodName: string;
  availablePeriodKeys: string[];
  frame: RemittanceKitFrame;
  remittance: StatutoryRemittanceReport;
  nisDetail: EmployeeNisDetailReport;
  ledger: StatutoryRemittanceLedger | null;
};

/**
 * Month-end remittance pack: statutory totals + employee NIS detail for one
 * payroll month. Reuses existing remittance and NIS detail loaders (posted
 * payslip snapshots only). Includes period×agency ledger (due → paid/filed).
 */
export async function getStatutoryRemittanceKit(input?: {
  periodKey?: string | null;
  actorUserId?: string | null;
  organizationId?: string | null;
}): Promise<StatutoryRemittanceKit> {
  const remittance = await getStatutoryRemittanceReport({
    periodKey: input?.periodKey,
    actorUserId: input?.actorUserId,
    organizationId: input?.organizationId,
  });

  const [nisDetail, ledger] = await Promise.all([
    getEmployeeNisDetailReport({
      periodKey: remittance.selectedPeriodKey,
      actorUserId: input?.actorUserId,
    }),
    getStatutoryRemittanceLedger({
      periodKey: remittance.selectedPeriodKey,
      actorUserId: input?.actorUserId,
      organizationId: input?.organizationId,
    }),
  ]);

  const availablePeriodKeys = [
    ...new Set([
      ...remittance.availablePeriodKeys,
      ...nisDetail.availablePeriodKeys,
    ]),
  ].sort((a, b) => b.localeCompare(a));

  return {
    selectedPeriodKey: remittance.selectedPeriodKey,
    periodName: remittance.periodName,
    availablePeriodKeys,
    frame: buildRemittanceKitFrame(remittance.selectedPeriodKey),
    remittance,
    nisDetail,
    ledger,
  };
}
