"use client";

import { useRouter } from "next/navigation";
import { Plus, Save, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  deleteCollectiveAgreement,
  deleteSickPayClass,
  saveCollectiveAgreement,
  saveSickPayClass,
  type SickListState,
} from "@/src/modules/hr/actions/manage-sick-lists";

const idle: SickListState = { status: "idle", message: "" };
type Action = (previous: SickListState, formData: FormData) => Promise<SickListState>;

function Row({
  id,
  name,
  save,
  remove,
  children,
  footer,
  testId,
}: {
  id: string;
  name: string;
  save: Action;
  remove: Action;
  children: (busy: boolean) => ReactNode;
  footer?: ReactNode;
  testId: string;
}) {
  const router = useRouter();
  const [run, saving] = useToastAction(save, idle, () => router.refresh());
  const [drop, removing] = useToastAction(remove, idle, () => router.refresh());
  const [confirm, dialog] = useConfirm();
  const busy = saving || removing;
  return (
    <li className="rounded-lg border border-border p-3" data-testid={testId}>
      <form onSubmit={submitKeepingValues(run)} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="id" value={id} />
        {children(busy)}
        <div className="ml-auto flex gap-2">
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            <Save />
            Save
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete ${name}`}
            disabled={busy}
            onClick={async () => {
              if (!(await confirm({ title: `Delete "${name}"?`, confirmLabel: "Delete", tone: "destructive" }))) return;
              const data = new FormData();
              data.set("id", id);
              drop(data);
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </form>
      {footer ? <p className="mt-2 text-xs text-muted-foreground">{footer}</p> : null}
      {dialog}
    </li>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1.5 text-sm ${className ?? ""}`}>
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Check({ name, label, defaultChecked, disabled }: { name: string; label: string; defaultChecked: boolean; disabled: boolean }) {
  return (
    <label className="flex h-9 items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4" disabled={disabled} />
      {label}
    </label>
  );
}

export type SickPayClassRow = {
  id: string;
  name: string;
  colour: string | null;
  payPercent: number;
  nisSupported: boolean;
  topUpToPercent: number | null;
  countsAsService: boolean;
  isActive: boolean;
  usedBy: string[];
};

function PayClassFields({ row, busy }: { row?: SickPayClassRow; busy: boolean }) {
  return (
    <>
      <Field label="Name" className="w-48">
        <Input name="name" defaultValue={row?.name ?? ""} maxLength={60} required disabled={busy} />
      </Field>
      <Field label="Colour">
        <Input name="colour" type="color" defaultValue={row?.colour ?? "#64748b"} className="h-9 w-14 p-1" disabled={busy} />
      </Field>
      <Field label="Pay %" className="w-24">
        <Input name="payPercent" inputMode="decimal" defaultValue={row ? String(row.payPercent) : ""} required disabled={busy} />
      </Field>
      <Check name="nisSupported" label="NIS-supported" defaultChecked={row?.nisSupported ?? false} disabled={busy} />
      <Field label="Top up NIS to %" className="w-32">
        <Input name="topUpToPercent" inputMode="decimal" defaultValue={row?.topUpToPercent == null ? "" : String(row.topUpToPercent)} disabled={busy} />
      </Field>
      <Check name="countsAsService" label="Counts as service" defaultChecked={row?.countsAsService ?? true} disabled={busy} />
      {row ? <Check name="isActive" label="Switched on" defaultChecked={row.isActive} disabled={busy} /> : null}
    </>
  );
}

/** Settings → Leave → Sick pay classes. */
export function SickPayClassesEditor({ rows }: { rows: SickPayClassRow[] }) {
  const router = useRouter();
  const [onAdd, adding] = useToastFormAction(saveSickPayClass, idle, () => router.refresh(), { resetOnSuccess: true });
  return (
    <div className="space-y-4" data-testid="sick-pay-classes">
      <ul className="space-y-3">
        {rows.map((row) => (
          <Row
            key={row.id}
            id={row.id}
            name={row.name}
            save={saveSickPayClass}
            remove={deleteSickPayClass}
            testId="sick-pay-class-row"
            footer={row.usedBy.length > 0 ? `Used by ${row.usedBy.join(", ")}.` : "No policy uses it yet."}
          >
            {(busy) => <PayClassFields row={row} busy={busy} />}
          </Row>
        ))}
      </ul>
      <form onSubmit={onAdd} className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-border p-3" data-testid="sick-pay-class-add">
        <PayClassFields busy={adding} />
        <Button type="submit" size="sm" disabled={adding} className="ml-auto">
          <Plus />
          Add
        </Button>
      </form>
    </div>
  );
}

export type CollectiveAgreementRow = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
  contractCount: number;
};

function AgreementFields({ row, busy }: { row?: CollectiveAgreementRow; busy: boolean }) {
  return (
    <>
      <Field label="Name" className="w-64">
        <Input name="name" defaultValue={row?.name ?? ""} maxLength={120} required disabled={busy} />
      </Field>
      <Field label="Code" className="w-28">
        <Input name="code" defaultValue={row?.code ?? ""} maxLength={30} disabled={busy} />
      </Field>
      <Field label="Description" className="min-w-48 flex-1">
        <Input name="description" defaultValue={row?.description ?? ""} maxLength={500} disabled={busy} />
      </Field>
      {row ? <Check name="isActive" label="Offered" defaultChecked={row.isActive} disabled={busy} /> : null}
    </>
  );
}

/** Settings → People & HR → Collective agreements. */
export function CollectiveAgreementsEditor({ rows }: { rows: CollectiveAgreementRow[] }) {
  const router = useRouter();
  const [onAdd, adding] = useToastFormAction(saveCollectiveAgreement, idle, () => router.refresh(), { resetOnSuccess: true });
  return (
    <div className="space-y-4" data-testid="collective-agreements">
      {rows.length > 0 ? (
        <ul className="space-y-3">
          {rows.map((row) => (
            <Row
              key={row.id}
              id={row.id}
              name={row.name}
              save={saveCollectiveAgreement}
              remove={deleteCollectiveAgreement}
              testId="collective-agreement-row"
              footer={row.contractCount > 0 ? `Named on ${row.contractCount} contract${row.contractCount === 1 ? "" : "s"}.` : "No contract names it yet."}
            >
              {(busy) => <AgreementFields row={row} busy={busy} />}
            </Row>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No collective agreements yet.</p>
      )}
      <form onSubmit={onAdd} className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-border p-3" data-testid="collective-agreement-add">
        <AgreementFields busy={adding} />
        <Button type="submit" size="sm" disabled={adding} className="ml-auto">
          <Plus />
          Add
        </Button>
      </form>
    </div>
  );
}
