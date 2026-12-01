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
import {
  buildStyledReportXlsx,
  sanitizeReportFileName,
} from "@/src/modules/reports/lib/export-xlsx";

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
  const buffer = await buildStyledReportXlsx({
    table: whatIfExportTable({
      periodName: outcome.period.name,
      result,
      currentLabels: outcome.currentLabels,
      draftLabels: outcome.draftLabels,
    }),
  });
  const fileName = sanitizeReportFileName(
    `statutory-what-if-${outcome.period.name}.xlsx`,
  );

  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${fileName}"`,
      "cache-control": "no-store",
    },
  });
}
