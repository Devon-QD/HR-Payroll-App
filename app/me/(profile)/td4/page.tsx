import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Term } from "@/src/components/ui/term";
import { buttonVariants } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { MePaySwitch } from "@/src/modules/hr/components/me-pay-switch";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { td4StatementRows } from "@/src/modules/payroll/components/td4-statement";
import { getOwnTd4Certificates } from "@/src/modules/payroll/data/get-td4-certificates";

export const metadata: Metadata = { title: "TD4" };
export const dynamic = "force-dynamic";

/** My Profile → Pay → TD4: the employee's issued TD4 certificates, by year. */
export default async function MyTd4Page() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own")) redirect("/");
  if (!capabilities.employeeId) redirect("/me");

  const [me, certificates] = await Promise.all([
    prisma.employee.findUnique({ where: { id: capabilities.employeeId }, select: { workforceCategory: true } }),
    getOwnTd4Certificates(capabilities.employeeId),
  ]);
  const current = certificates.filter((cert) => cert.status === "ISSUED");
  const replaced = certificates.filter((cert) => cert.status === "SUPERSEDED");

  return (
    <div className="space-y-4" data-testid="me-td4">
      <MePaySwitch current="td4" showExpenses={me?.workforceCategory !== "BOARD"} />
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-heading">TD4 certificates</h2>
        <p className="text-sm text-muted-foreground">
          Your <Term code="TD4">TD4</Term> (Certificate of Emoluments) shows what we paid you in a year and the tax,{" "}
          <Term code="NIS">NIS</Term> and <Term code="HS">Health Surcharge</Term> taken off. You need it for your income
          tax return. If something looks wrong, tell HR through Request help.
        </p>
      </div>
      {current.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">No TD4 has been issued to you yet. They&apos;re issued after the end of each year, by 28 February.</p>
      ) : (
        current.map((cert) => (
          <section key={cert.id} className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="me-td4-certificate">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-heading">
                {cert.incomeYear} {cert.certificateType !== "Income" ? `(${cert.certificateType})` : ""}
                {cert.version > 1 ? <Badge variant="info" className="ml-2">Corrected</Badge> : null}
              </h3>
              <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={`/me/td4/print?id=${cert.id}`} target="_blank" data-testid="me-td4-print">
                Print or save as PDF
              </Link>
            </div>
            {cert.issuedAt ? <p className="text-xs text-muted-foreground">Issued {formatDisplayDate(new Date(cert.issuedAt))}</p> : null}
            {cert.amendmentReason ? <p className="text-xs text-muted-foreground">Correction: {cert.amendmentReason}</p> : null}
            {cert.figures ? (
              <table className="w-full max-w-xl text-sm">
                <tbody>
                  {td4StatementRows(cert.figures).map(([label, value]) => (
                    <tr key={label} className="border-b border-border/50">
                      <td className="py-1.5 pr-4 text-muted-foreground">{label}</td>
                      <td className="py-1.5 text-right tabular-nums">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </section>
        ))
      )}
      {current.length > 0 && me?.workforceCategory !== "BOARD" ? (
        <p className="text-sm text-muted-foreground">
          Something wrong?{" "}
          <Link href="/messages/r/new?desk=ACCOUNTS&category=PAYROLL_QUERY" className="text-primary underline-offset-4 hover:underline" data-testid="me-td4-report">
            Tell Accounts
          </Link>{" "}
          which year and figure, and they&apos;ll correct it. Corrected certificates replace the old one here.
        </p>
      ) : null}
      {replaced.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {replaced.length} earlier {replaced.length === 1 ? "version was" : "versions were"} replaced by a corrected certificate; use the corrected one above.
        </p>
      ) : null}
    </div>
  );
}
