"use server";

import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  runStatutoryWhatIf,
  type StatutoryWhatIfOutcome,
} from "@/src/modules/payroll/data/run-statutory-what-if";
import { maskWhatIfResult } from "@/src/modules/payroll/lib/statutory-what-if";
import {
  parseStatutoryWhatIfRequest,
  PAYROLL_SALARY_VISIBILITY_CAPABILITIES,
  STATUTORY_WHAT_IF_CAPABILITIES,
} from "@/src/modules/payroll/lib/statutory-what-if-request";

/**
 * Run a statutory what-if for one pay period. Read-only — calculates in memory
 * and returns differences; no configuration, payslip or pay run is written.
 */
export async function previewStatutoryWhatIf(
  payload: unknown,
): Promise<StatutoryWhatIfOutcome> {
  if (!(await isFeatureEnabled("payroll"))) {
    return { ok: false, message: "The Payroll area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }
  const actor = await requireActor(...STATUTORY_WHAT_IF_CAPABILITIES);
  if (!actor.ok) {
    return { ok: false, message: actor.message };
  }

  const request = parseStatutoryWhatIfRequest(payload);
  if (!request) {
    return { ok: false, message: "Choose a pay period." };
  }
  if (!request.paye && !request.nisVersionEffectiveFrom && !request.healthConfigId) {
    return {
      ok: false,
      message: "Enter a draft PAYE configuration or pick an NIS / Health Surcharge schedule.",
    };
  }

  const outcome = await runStatutoryWhatIf(request);
  if (!outcome.ok) {
    return outcome;
  }
  return {
    ...outcome,
    result: maskWhatIfResult(
      outcome.result,
      actor.actor.canAny(...PAYROLL_SALARY_VISIBILITY_CAPABILITIES),
    ),
  };
}
