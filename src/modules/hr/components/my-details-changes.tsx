"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import { Landmark, PencilLine } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  type ChangeRequestFormState,
  submitBankChangeRequest,
  submitPersonalChangeRequest,
  updateMyContactDetails,
  withdrawChangeRequest,
} from "@/src/modules/hr/actions/employee-change-requests";
import type { ChangeRequestRow, MyChangeRequests } from "@/src/modules/hr/data/get-employee-change-requests";
import { ID_TYPE_LABELS, ID_TYPES } from "@/src/modules/hr/lib/employee-change-request";
import {
  formatTtFinancialInstitutionLabel,
  getTtFinancialInstitutionsGrouped,
  OTHER_FINANCIAL_INSTITUTION_ID,
} from "@/src/modules/payroll/lib/tt-financial-institutions";

const idle: ChangeRequestFormState = { status: "idle", message: "" };
const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs";

export const STATUS_LABEL: Record<ChangeRequestRow["status"], string> = {
  PENDING: "Waiting",
  APPROVED: "Approved",
  REJECTED: "Not approved",
  WITHDRAWN: "Withdrawn",
};

function useToastOnResult(state: ChangeRequestFormState, onSuccess: () => void) {
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      onSuccess();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per result
  }, [state]);
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function ContactDialog({ data, open, onOpenChange }: { data: MyChangeRequests; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending] = useActionState(updateMyContactDetails, idle);
  useToastOnResult(state, () => onOpenChange(false));
  const errors = state.fieldErrors ?? {};
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Contact details</DialogTitle>
          <DialogDescription>These save straight away.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-3" data-testid="contact-details-form">
          <Field id="phone" label="Phone" error={errors.phone}>
            <Input id="phone" name="phone" type="tel" defaultValue={data.contacts.phone ?? ""} />
          </Field>
          <Field id="emergencyContactName" label="Emergency contact name" error={errors.emergencyContactName}>
            <Input id="emergencyContactName" name="emergencyContactName" defaultValue={data.contacts.emergencyContactName ?? ""} />
          </Field>
          <Field id="emergencyContactRelationship" label="Relationship" error={errors.emergencyContactRelationship}>
            <Input
              id="emergencyContactRelationship"
              name="emergencyContactRelationship"
              defaultValue={data.contacts.emergencyContactRelationship ?? ""}
            />
          </Field>
          <Field id="emergencyContactPhone" label="Emergency contact phone" error={errors.emergencyContactPhone}>
            <Input id="emergencyContactPhone" name="emergencyContactPhone" type="tel" defaultValue={data.contacts.emergencyContactPhone ?? ""} />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PersonalDialog({ data, open, onOpenChange }: { data: MyChangeRequests; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending] = useActionState(submitPersonalChangeRequest, idle);
  useToastOnResult(state, () => onOpenChange(false));
  const errors = state.fieldErrors ?? {};
  const p = data.personal;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change personal details</DialogTitle>
          <DialogDescription>
            HR checks these before they change. Change only what&apos;s wrong; leave the rest as it is.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-3" data-testid="personal-change-form">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="firstName" label="First name" error={errors.firstName}>
              <Input id="firstName" name="firstName" defaultValue={p.firstName ?? ""} />
            </Field>
            <Field id="middleName" label="Middle name" error={errors.middleName}>
              <Input id="middleName" name="middleName" defaultValue={p.middleName ?? ""} />
            </Field>
            <Field id="lastName" label="Last name" error={errors.lastName}>
              <Input id="lastName" name="lastName" defaultValue={p.lastName ?? ""} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="preferredName" label="Preferred name" error={errors.preferredName}>
              <Input id="preferredName" name="preferredName" defaultValue={p.preferredName ?? ""} />
            </Field>
            <Field id="dateOfBirth" label="Date of birth" error={errors.dateOfBirth}>
              <Input id="dateOfBirth" name="dateOfBirth" type="date" defaultValue={p.dateOfBirth ?? ""} />
            </Field>
          </div>
          <Field
            id="personalEmail"
            label="Personal email"
            hint="This is also how you sign in. Once HR approves, you'll sign in with the new address."
            error={errors.personalEmail}
          >
            <Input id="personalEmail" name="personalEmail" type="email" defaultValue={p.personalEmail ?? ""} />
          </Field>
          <Field id="address" label="Address" error={errors.address}>
            <Textarea id="address" name="address" rows={2} defaultValue={p.address ?? ""} />
          </Field>
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-xs text-muted-foreground">
              Identity numbers: shown masked; type a new number only to change one
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="nisNumber" label="NIS number" error={errors.nisNumber}>
                <Input id="nisNumber" name="nisNumberNew" placeholder={p.nisNumber ?? "Not on file"} autoComplete="off" />
              </Field>
              <Field id="birNumber" label="BIR number" error={errors.birNumber}>
                <Input id="birNumber" name="birNumberNew" placeholder={p.birNumber ?? "Not on file"} autoComplete="off" />
              </Field>
              <Field id="idType" label="ID type" error={errors.idType}>
                <select id="idType" name="idType" className={selectClass} defaultValue={p.idType ?? ""}>
                  <option value="">Not on file</option>
                  {ID_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ID_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="idNumber" label="ID number" error={errors.idNumber}>
                <Input id="idNumber" name="idNumberNew" placeholder={p.idNumber ?? "Not on file"} autoComplete="off" />
              </Field>
            </div>
          </fieldset>
          <Field id="personalNote" label="Note for HR (optional)">
            <Textarea id="personalNote" name="note" rows={2} placeholder="For example: name changed after marriage; certificate to follow." />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send to HR"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BankDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending] = useActionState(submitBankChangeRequest, idle);
  const [institution, setInstitution] = useState("");
  useToastOnResult(state, () => onOpenChange(false));
  const errors = state.fieldErrors ?? {};
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change the account you&apos;re paid into</DialogTitle>
          <DialogDescription>
            Payroll approves it after 3 working days, so you can stop a change you didn&apos;t make. You&apos;re paid to
            your current account until then.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-3" data-testid="bank-change-form">
          <Field id="financialInstitutionId" label="Bank" error={errors.financialInstitutionId}>
            <select
              id="financialInstitutionId"
              name="financialInstitutionId"
              className={selectClass}
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
            >
              <option value="">Choose your bank</option>
              {getTtFinancialInstitutionsGrouped().map((group) => (
                <optgroup key={group.categoryId} label={group.label}>
                  {group.institutions.map((row) => (
                    <option key={row.id} value={row.id}>
                      {formatTtFinancialInstitutionLabel(row)}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value={OTHER_FINANCIAL_INSTITUTION_ID}>Other</option>
            </select>
          </Field>
          {institution === OTHER_FINANCIAL_INSTITUTION_ID ? (
            <Field id="otherBankName" label="Bank name" error={errors.otherBankName}>
              <Input id="otherBankName" name="otherBankName" />
            </Field>
          ) : null}
          <Field id="branchName" label="Branch (optional)">
            <Input id="branchName" name="branchName" />
          </Field>
          <Field id="accountHolderName" label="Name on the account" error={errors.accountHolderName}>
            <Input id="accountHolderName" name="accountHolderName" />
          </Field>
          <Field id="accountType" label="Account type" error={errors.accountType}>
            <select id="accountType" name="accountType" className={selectClass} defaultValue="SAVINGS">
              <option value="SAVINGS">Savings</option>
              <option value="CHEQUING">Chequing</option>
              <option value="CURRENT">Current</option>
              <option value="CREDIT_UNION_SHARES">Credit union shares</option>
              <option value="OTHER">Other</option>
            </select>
          </Field>
          <Field id="accountNumber" label="Account number" error={errors.accountNumber}>
            <Input id="accountNumber" name="accountNumber" inputMode="numeric" autoComplete="off" />
          </Field>
          <Field id="accountNumberConfirm" label="Account number again">
            <Input id="accountNumberConfirm" name="accountNumberConfirm" inputMode="numeric" autoComplete="off" />
          </Field>
          <Field id="bankNote" label="Note for payroll (optional)">
            <Textarea id="bankNote" name="note" rows={2} />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send to payroll"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawButton({ requestId }: { requestId: string }) {
  const [action, pending] = useToastAction(withdrawChangeRequest, idle);
  return (
    <form action={action}>
      <input type="hidden" name="requestId" value={requestId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Withdraw
      </Button>
    </form>
  );
}

export function ChangeLines({ row }: { row: ChangeRequestRow }) {
  return (
    <ul className="space-y-0.5 text-sm">
      {row.lines.map((line) => (
        <li key={line.label}>
          <span className="text-muted-foreground">{line.label}: </span>
          {line.from ? (
            <>
              <span className="line-through decoration-muted-foreground/60">{line.from}</span> →{" "}
            </>
          ) : null}
          <span className="font-medium">{line.to ?? "(blank)"}</span>
        </li>
      ))}
    </ul>
  );
}

/** My Profile: update contacts, ask for personal or bank changes, follow your requests. */
export function MyDetailsChanges({ data }: { data: MyChangeRequests }) {
  const [openDialog, setOpenDialog] = useState<"contacts" | "personal" | "bank" | null>(null);
  const pendingKinds = new Set(data.requests.filter((row) => row.status === "PENDING").map((row) => row.kind));
  const primary = data.payAccounts.find((row) => row.isPrimary) ?? data.payAccounts[0];

  return (
    <CalmCard icon={PencilLine} title="Update your details" id="update-details">
      <div className="flex flex-col gap-4" data-testid="my-details-changes">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setOpenDialog("contacts")}>
            Edit contact details
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpenDialog("personal")}
            disabled={pendingKinds.has("PERSONAL")}
            title={pendingKinds.has("PERSONAL") ? "You already have a change waiting for HR." : undefined}
          >
            Change personal details
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpenDialog("bank")}
            disabled={pendingKinds.has("BANK")}
            title={pendingKinds.has("BANK") ? "You already have a bank change waiting for payroll." : undefined}
          >
            Change bank account
          </Button>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Landmark className="size-4" aria-hidden />
          {primary ? (
            <span>
              Paid to <span className="font-medium text-foreground">{primary.bankName} ••••{primary.last4}</span>
              {data.payAccounts.length > 1 ? ` and ${data.payAccounts.length - 1} more account${data.payAccounts.length > 2 ? "s" : ""}` : ""}
            </span>
          ) : (
            <span>No pay account on file.</span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          <a href="/me/export" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="download-my-data">
            Download my data
          </a>{" "}
          (a file with your record, leave, payslip totals, assets and requests).
        </p>
        <p className="text-xs text-muted-foreground">
          Phone and emergency contact save straight away. Name, date of birth, address, sign-in email and ID numbers
          go to HR; bank changes go to payroll.
        </p>

        {data.requests.length > 0 ? (
          <ul className="flex flex-col divide-y rounded-lg border" data-testid="my-change-requests">
            {data.requests.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{row.kind === "BANK" ? "Bank account" : "Personal details"}</span>
                    <Badge variant={row.status === "PENDING" ? "secondary" : row.status === "APPROVED" ? "default" : "outline"}>
                      {STATUS_LABEL[row.status]}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatDisplayDate(row.createdAt)}
                      {row.status === "PENDING" && row.availableFrom
                        ? ` · payroll can approve from ${formatDisplayDate(row.availableFrom)}`
                        : ""}
                    </span>
                  </div>
                  <ChangeLines row={row} />
                  {row.decisionNote ? <p className="text-sm text-muted-foreground">&ldquo;{row.decisionNote}&rdquo;</p> : null}
                </div>
                {row.status === "PENDING" ? <WithdrawButton requestId={row.id} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <ContactDialog data={data} open={openDialog === "contacts"} onOpenChange={(open) => setOpenDialog(open ? "contacts" : null)} />
      <PersonalDialog data={data} open={openDialog === "personal"} onOpenChange={(open) => setOpenDialog(open ? "personal" : null)} />
      <BankDialog open={openDialog === "bank"} onOpenChange={(open) => setOpenDialog(open ? "bank" : null)} />
    </CalmCard>
  );
}
