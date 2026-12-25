"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CircleStop, DoorOpen, RefreshCw } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import type { HomeContractDecision } from "@/src/core/dashboard/home-decision";
import { closeEmploymentContract, type CloseContractFormState } from "@/src/modules/hr/actions/close-employment-contract";
import { startEmployeeOffboarding, type LifecycleActionState } from "@/src/modules/hr/actions/manage-employee-lifecycle";

const leavingIdle: LifecycleActionState = { status: "idle", message: "" };
const closeIdle: CloseContractFormState = { status: "idle", message: "" };

/** A changed contract is a refusal here too: say it, never stay quiet. */
async function closeOnHome(previous: CloseContractFormState, formData: FormData): Promise<CloseContractFormState> {
  const result = await closeEmploymentContract(previous, formData);
  return result.status === "conflict" ? { ...result, status: "error" } : result;
}

/**
 * The three ways a contract end goes, on Home: renew it (the full contract
 * form, since a renewal has pay and terms to set), let it end (starts their
 * leaving with "End of contract", whose tasks then close the contract), or,
 * once the end date has passed, close the contract now.
 */
export function ContractEndChoices({ result, onDone }: { result: HomeContractDecision; onDone: (word: string) => void }) {
  const { contract } = result;
  const ended = contract.endDate <= result.today;
  const [choice, setChoice] = useState<"none" | "end" | "close">("none");
  const [lastDay, setLastDay] = useState(contract.endDate);
  const [confirmed, setConfirmed] = useState(false);
  const [startLeaving, leavingPending] = useToastAction(startEmployeeOffboarding, leavingIdle, () => onDone("leaving started"));
  const [closeNow, closePending] = useToastAction(closeOnHome, closeIdle, () => onDone("contract closed"));

  if (result.renewal) {
    return (
      <Settled testId="home-contract-renewing">
        A renewal is already on its way ({result.renewal.status.toLowerCase().replaceAll("_", " ")}).{" "}
        <Link href={result.renewal.href} className="font-medium underline underline-offset-4">Open the renewal</Link>
      </Settled>
    );
  }

  const canLetItEnd = result.canStartLeaving && !result.leaving;

  return (
    <div className="space-y-4" data-testid="home-contract-choices">
      {result.leaving ? (
        <Settled testId="home-contract-leaving">
          Their leaving is already started
          {result.leaving.lastWorkingDate ? `, last day ${formatDisplayDate(result.leaving.lastWorkingDate)}` : ""}.{" "}
          <Link href={result.leaving.href} className="font-medium underline underline-offset-4">Open their leaving</Link>
        </Settled>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Link href={result.renewHref} data-option="1" className={buttonVariants({ variant: choice === "none" ? "default" : "outline", size: "sm" })}>
          <RefreshCw aria-hidden />
          Renew or extend
          <ArrowUpRight aria-hidden />
        </Link>
        {canLetItEnd ? (
          <Button type="button" size="sm" variant={choice === "end" ? "default" : "outline"} data-option="2" data-option-pick onClick={() => setChoice("end")} aria-expanded={choice === "end"}>
            <DoorOpen aria-hidden />
            Let it end
          </Button>
        ) : null}
        {ended ? (
          <Button type="button" size="sm" variant={choice === "close" ? "default" : "outline"} data-option={canLetItEnd ? "3" : "2"} data-option-pick onClick={() => setChoice("close")} aria-expanded={choice === "close"}>
            <CircleStop aria-hidden />
            Close the contract
          </Button>
        ) : null}
      </div>

      {choice === "end" && canLetItEnd ? (
        <form
          className="space-y-3 rounded-lg border border-border p-3"
          data-testid="home-contract-end-form"
          onSubmit={(event) => {
            event.preventDefault();
            startLeaving(new FormData(event.currentTarget));
          }}
        >
          <input type="hidden" name="employeeId" value={contract.employeeId} />
          <input type="hidden" name="reasonCode" value="END_OF_CONTRACT" />
          <input type="hidden" name="loginCloses" value="LAST_DAY" />
          <input type="hidden" name="separationDate" value={lastDay} />
          <p className="text-sm text-muted-foreground">
            This starts their leaving with the reason &ldquo;End of contract&rdquo;. The leaving tasks then go to the
            people who do them, and one of them closes the contract. Their login closes after their last day.
          </p>
          <div>
            <FieldLabel htmlFor="home-contract-last-day">Last working day</FieldLabel>
            <Input
              id="home-contract-last-day"
              name="lastWorkingDate"
              type="date"
              className="mt-1.5 w-48"
              value={lastDay}
              max={contract.endDate}
              onChange={(event) => setLastDay(event.target.value)}
              required
            />
          </div>
          <Button type="submit" size="sm" disabled={leavingPending || !lastDay}>
            {leavingPending ? "Starting…" : "Start their leaving"}
          </Button>
        </form>
      ) : null}

      {choice === "close" && ended ? (
        <form
          className="space-y-3 rounded-lg border border-border p-3"
          data-testid="home-contract-close-form"
          onSubmit={(event) => {
            event.preventDefault();
            closeNow(new FormData(event.currentTarget));
          }}
        >
          <input type="hidden" name="employeeId" value={contract.employeeId} />
          <input type="hidden" name="contractId" value={contract.id} />
          <input type="hidden" name="updatedAt" value={contract.updatedAt} />
          <input type="hidden" name="closureStatus" value="EXPIRED" />
          <input type="hidden" name="effectiveDate" value={contract.endDate} />
          <input type="hidden" name="stayOnPage" value="1" />
          <p className="text-sm text-muted-foreground">
            Closes it as completed on {formatDisplayDate(contract.endDate)}. Their employment status stays as it is;
            to end a contract early or change their status, use the full page.
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirmed" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5" />
            The contract ended and is not being renewed.
          </label>
          <Button type="submit" size="sm" variant="destructive" disabled={closePending || !confirmed}>
            {closePending ? "Closing…" : "Close contract"}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function Settled({ testId, children }: { testId: string; children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-border bg-muted/50 p-3 text-sm" data-testid={testId}>
      {children}
    </p>
  );
}
