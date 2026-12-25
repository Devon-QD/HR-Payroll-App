"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { toast } from "sonner";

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
import {
  bulkUploadEmployeeFileChecklist,
  type BulkUploadActionState,
} from "@/src/modules/hr/actions/bulk-upload-employee-file";
import type { PackChecklistSlot } from "@/src/modules/hr/lib/employee-file-checklist";
import { buildBulkUploadSlots } from "@/src/modules/hr/lib/employee-file-bulk-upload";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: BulkUploadActionState = {
  status: "idle",
  message: "",
  uploadedCount: 0,
  errors: [],
};

const UPLOAD_HASH = "#upload";

type EmployeeFileBulkUploadProps = {
  employeeId: string;
  slots: PackChecklistSlot[];
  packName?: string | null;
  /** Open automatically when the URL hash is `#upload`. */
  openOnHash?: boolean;
  /** Show an inline trigger button (default true). */
  showTrigger?: boolean;
  /** Controlled open (optional). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * Reusable bulk onboarding upload dialog.
 * Mount on the employee file page; UX can deep-link with `#upload`.
 */
export function EmployeeFileBulkUpload({
  employeeId,
  slots,
  packName = null,
  openOnHash = false,
  showTrigger = true,
  open: controlledOpen,
  onOpenChange,
}: EmployeeFileBulkUploadProps) {
  const router = useRouter();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);

    if (!next && openOnHash && window.location.hash === UPLOAD_HASH) {
      const url = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(null, "", url);
    }
  };

  const [state, action, pending] = useKeepValuesFormAction(
    bulkUploadEmployeeFileChecklist,
    initialState, { resetOnSuccess: true },
  );

  const uploadSlots = buildBulkUploadSlots(slots);

  useEffect(() => {
    if (!openOnHash) {
      return;
    }

    const syncFromHash = () => {
      if (window.location.hash === UPLOAD_HASH) {
        setOpen(true);
      }
    };

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open sync is hash-driven
  }, [openOnHash]);

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setOpen(false);
      router.refresh();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast on action result only
  }, [state, router]);

  return (
    <>
      {showTrigger ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {packName
              ? `Upload several ${packName} documents in one session.`
              : "Upload several checklist documents in one session."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (openOnHash) {
                window.location.hash = "upload";
              }
              setOpen(true);
            }}
          >
            <FileUp />
            Bulk upload
          </Button>
        </div>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Bulk upload</DialogTitle>
            <DialogDescription>
              Map each file to a checklist slot
              {packName ? ` from ${packName}` : ""}. Leave a slot empty to skip
              it.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={action} className="space-y-4">
            <input type="hidden" name="employeeId" value={employeeId} />

            <ul className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
              {uploadSlots.map((slot) => (
                <li key={slot.itemType} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor={`bulk-${slot.itemType}`}
                      className="text-sm font-medium"
                    >
                      {slot.label}
                    </label>
                    <span className="text-xs text-muted-foreground">
                      {slot.required ? "Required" : "Optional"}
                    </span>
                  </div>
                  <Input
                    id={`bulk-${slot.itemType}`}
                    type="file"
                    name={slot.fieldName}
                    accept=".pdf,.doc,.docx,image/*"
                    className="text-xs"
                  />
                </li>
              ))}
            </ul>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Uploading…" : "Upload selected"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
