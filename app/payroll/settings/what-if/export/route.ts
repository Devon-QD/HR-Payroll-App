import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { runStatutoryWhatIf } from "@/src/modules/payroll/data/run-statutory-what-if";
import {
  maskWhatIfResult,
  whatIfExportTable,
} from "@/src/modules/payroll/lib/statutory-what-if";
import {
  parseStatutoryWhatIfRequest,
  PAYROLL_SALARY_VISIBILITY_CAPABILITIES,
  STATUTORY_WHAT_IF_CAPABILITIES,
} from "@/src/modules/payroll/lib/statutory-what-if-request";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** XLSX of a statutory what-if (recomputed server-side; read-only). */
export async function POST(request: Request) {
  if (!(await isFeatureEnabled("payroll"))) {
    return new Response("Not found", { status: 404 });
  }
  const actor = await requireActor(...STATUTORY_WHAT_IF_CAPABILITIES);
  if (!actor.ok) {
    return new Response(actor.message, { status: 403 });
  }

  const parsed = parseStatutoryWhatIfRequest(
    await request.json().catch(() => null),
  );
  if (!parsed) {
    return new Response("Choose a pay period.", { status: 400 });
  }

  const outcome = await runStatutoryWhatIf(parsed);
  if (!outcome.ok) {
    return new Response(outcome.message, { status: 400 });
  }

  const result = maskWhatIfResult(
    outcome.result,
    actor.actor.canAny(...PAYROLL_SALARY_VISIBILITY_CAPABILITIES),
  );
  return reportXlsxResponse({
    tables: [
      whatIfExportTable({
        periodName: outcome.period.name,
        result,
        currentLabels: outcome.currentLabels,
        draftLabels: outcome.draftLabels,
      }),
    ],
    fileNameBase: `statutory-what-if-${outcome.period.name}`,
  });
}
