"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { answerTd4PaidBefore, type Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";
import type { Td4StartQuestion } from "@/src/modules/payroll/data/get-td4-annual-return";

const idle: Td4ActionState = { status: "idle", message: "" };

function QuestionRow({ question, year, canChange }: { question: Td4StartQuestion; year: number; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(answerTd4PaidBefore, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  const answer = question.paidBeforeEdgeConnect;
  return (
    <tr className="border-b border-border/50 align-top" data-testid="td4-start-question">
      <td className="py-2 pr-3">
        <p className="font-medium">{question.employeeName}</p>
        <p className="text-xs text-muted-foreground">{question.employeeNumber}</p>
      </td>
      <td data-label="Dates" className="py-2 pr-3 text-xs text-muted-foreground">
        Hired {question.hireDate ? formatDisplayDate(new Date(`${question.hireDate}T12:00:00Z`)) : "—"}
        <br />
        First EdgeConnect payslip: {question.firstPaidMonth}
      </td>
      <td data-label="Answer" className="py-2 pr-3">
        {answer === null && !question.hasOpeningBalance ? (
          <Badge variant="warning">Needs an answer</Badge>
        ) : answer === false ? (
          <span className="text-sm">No: EdgeConnect pay only</span>
        ) : (
          <span className="text-sm">
            Yes: opening balance{" "}
            {question.hasOpeningBalance ? (
              "entered"
            ) : (
              <Link href={`/payroll/employees/${question.employeeId}`} className="text-primary underline-offset-4 hover:underline">
                needed
              </Link>
            )}
          </span>
        )}
        <p className="text-xs text-muted-foreground">Weeks counted from {formatDisplayDate(new Date(`${question.paidFrom}T12:00:00Z`))}</p>
      </td>
      <td data-label="" className="py-2 text-right">
        {canChange ? (
          <form onSubmit={onSubmit} className="inline-flex flex-wrap justify-end gap-2">
            <input type="hidden" name="employeeId" value={question.employeeId} />
            <input type="hidden" name="year" value={year} />
            <Button type="submit" name="answer" value="no" size="sm" variant={answer === false ? "default" : "outline"} disabled={pending || answer === false} data-testid="td4-answer-no">
              No, new to us
            </Button>
            <Button type="submit" name="answer" value="yes" size="sm" variant={answer === true ? "default" : "outline"} disabled={pending || answer === true} data-testid="td4-answer-yes">
              Yes, we paid them
            </Button>
          </form>
        ) : null}
      </td>
    </tr>
  );
}

/**
 * "When we started paying each person": everyone hired before their first
 * EdgeConnect payslip of the year. Pay from a previous employer is that
 * employer's TD4, so the usual answer is "No, new to us".
 */
export function Td4StartQuestions({ questions, year, canChange }: { questions: Td4StartQuestion[]; year: number; canChange: boolean }) {
  if (questions.length === 0) return null;
  const open = questions.filter((question) => question.paidBeforeEdgeConnect === null && !question.hasOpeningBalance).length;
  return (
    <section id="when-we-started-paying" className="scroll-mt-20 space-y-3 rounded-xl border border-border bg-card p-5" data-testid="td4-start-questions">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-heading">When we started paying each person</h2>
        <p className="text-xs text-muted-foreground">
          These people were hired before their first EdgeConnect payslip in {year}. Did we pay them in between (for example on the old payroll)? If they were new to
          us, or not paid until then, choose <strong>No</strong>: their TD4 covers only what we paid, and weeks are counted from their first payslip. Pay from a previous
          employer is on that employer&apos;s TD4. If we did pay them, choose <strong>Yes</strong> and enter that pay as an opening balance.
        </p>
        {open > 0 ? <p className="text-xs font-medium text-warning-ink">{open} still to answer.</p> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="phone-cards w-full min-w-[48rem] text-sm">
          <thead>
            <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Employee</th>
              <th className="py-2 pr-3 font-medium">Dates</th>
              <th className="py-2 pr-3 font-medium">Answer</th>
              <th className="py-2 text-right font-medium">Did we pay them before?</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((question) => (
              <QuestionRow key={question.employeeId} question={question} year={year} canChange={canChange} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
