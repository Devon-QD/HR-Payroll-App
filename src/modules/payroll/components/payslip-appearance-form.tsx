"use client";

import { useEffect, useState } from "react";
import { ImageIcon, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  removePayslipWatermark,
  restoreDefaultPayslipWatermark,
  setPayslipWatermarkMode,
  updatePayslipDisplayPreferences,
  uploadPayslipWatermark,
  type PayslipAppearanceFormState,
} from "@/src/modules/payroll/actions/manage-payslip-appearance";
import {
  DEFAULT_PAYSLIP_WATERMARK_SRC,
  type PayslipAppearanceSettings,
  type PayslipLineDetailVisibility,
} from "@/src/modules/payroll/lib/payslip-appearance";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const lineDetailOptions: Array<{
  key: keyof PayslipLineDetailVisibility;
  label: string;
  description: string;
}> = [
  {
    key: "nis",
    label: "Display NIS details beneath NIS",
    description:
      "Shows the NIS class, weekly rate, and number of weeks used for the deduction.",
  },
  {
    key: "healthSurcharge",
    label: "Display the weekly rate beneath Health Surcharge",
    description:
      "Shows the weekly rate and number of weeks used for the deduction.",
  },
  {
    key: "bankTransferAccount",
    label: "Display the account ending beneath bank transfers",
    description:
      "Shows the last four digits, such as ••••9431, under amounts sent to another bank account.",
  },
  {
    key: "outsideAch",
    label: "Display “Paid outside ACH” beneath manual payments",
    description:
      "Shows the note under payees that are paid by hand, such as a credit union.",
  },
  {
    key: "otherDeductions",
    label: "Display notes beneath other deductions",
    description:
      "Shows any note saved with the remaining deductions, such as a loan balance.",
  },
  {
    key: "netPayAccount",
    label: "Display the account ending beneath the net pay bank",
    description:
      "Shows the last four digits, such as ....9431, under Payment destination.",
  },
];

const idle: PayslipAppearanceFormState = { status: "idle", message: "" };

function useFormToast(state: PayslipAppearanceFormState) {
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);
}

export function PayslipAppearanceForm({
  settings,
  previewSrc,
  canManage,
}: {
  settings: PayslipAppearanceSettings;
  previewSrc: string | null;
  canManage: boolean;
}) {
  const [uploadState, uploadAction, uploadPending] = useKeepValuesFormAction(
    uploadPayslipWatermark,
    idle,
    { resetOnSuccess: true },
  );
  const [modeState, modeAction, modePending] = useKeepValuesFormAction(
    setPayslipWatermarkMode,
    idle,
  );
  const [removeState, removeAction, removePending] = useKeepValuesFormAction(
    removePayslipWatermark,
    idle,
  );
  const [restoreState, restoreAction, restorePending] = useKeepValuesFormAction(
    restoreDefaultPayslipWatermark,
    idle,
  );
  const [displayState, displayAction, displayPending] = useKeepValuesFormAction(
    updatePayslipDisplayPreferences,
    idle,
  );
  const [fileLabel, setFileLabel] = useState<string | null>(null);

  useFormToast(uploadState);
  useFormToast(modeState);
  useFormToast(removeState);
  useFormToast(restoreState);
  useFormToast(displayState);

  const pending =
    uploadPending ||
    modePending ||
    removePending ||
    restorePending ||
    displayPending;
  const modeLabel =
    settings.watermarkMode === "none"
      ? "Off"
      : settings.watermarkMode === "custom"
        ? "Custom image"
        : "Default brand mark";

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SectionHeading icon={ImageIcon}>Background preview</SectionHeading>
          <Badge
            variant={
              settings.watermarkMode === "none" ? "secondary" : "success"
            }
          >
            {modeLabel}
          </Badge>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          Soft watermark centered behind payslip content on screen and print.
          Keep contrast low so numbers stay readable.
        </p>
        <div className="relative mx-auto flex min-h-56 max-w-xl items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-background">
          {previewSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- settings preview of uploaded/default asset
            <img
              src={previewSrc}
              alt=""
              className="max-h-48 max-w-[85%] object-contain opacity-[0.18]"
            />
          ) : (
            <p className="px-6 text-center text-sm text-muted-foreground">
              No background image — payslips print without a watermark.
            </p>
          )}
          <div className="pointer-events-none absolute inset-x-8 top-8 space-y-2 opacity-40">
            <div className="h-3 w-1/3 rounded bg-foreground/20" />
            <div className="h-2 w-2/3 rounded bg-foreground/10" />
            <div className="h-2 w-1/2 rounded bg-foreground/10" />
          </div>
        </div>
        {settings.watermarkMode === "custom" && settings.customFileName ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Current file: {settings.customFileName}
          </p>
        ) : settings.watermarkMode === "default" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Using packaged default at{" "}
            <code className="text-xs">{DEFAULT_PAYSLIP_WATERMARK_SRC}</code>
          </p>
        ) : null}
      </section>

      {canManage ? (
        <>
          <section className="space-y-3">
            <SectionHeading>Upload or replace</SectionHeading>
            <p className="text-sm text-muted-foreground">
              PNG, JPEG, or WebP up to 2 MB. Transparent PNGs work best.
            </p>
            <form onSubmit={uploadAction} className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-xs font-medium text-muted-foreground">
                  Image file
                </span>
                <input
                  type="file"
                  name="watermark"
                  accept="image/png,image/jpeg,image/webp"
                  required
                  disabled={pending}
                  className="block w-full max-w-sm text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    setFileLabel(file?.name ?? null);
                  }}
                />
                {fileLabel ? (
                  <span className="text-xs text-muted-foreground">
                    Selected: {fileLabel}
                  </span>
                ) : null}
              </label>
              <Button type="submit" disabled={pending}>
                <Upload />
                {uploadPending ? "Uploading…" : "Save image"}
              </Button>
            </form>
          </section>

          <section className="space-y-3">
            <SectionHeading>Payslip lines</SectionHeading>
            <form onSubmit={displayAction} className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  Payslip print format
                </legend>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="printFormat"
                    value="standard"
                    defaultChecked={settings.printFormat !== "compact"}
                    disabled={pending}
                    className="mt-1"
                  />
                  <span>Standard — current spacing</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="printFormat"
                    value="compact"
                    defaultChecked={settings.printFormat === "compact"}
                    disabled={pending}
                    className="mt-1"
                  />
                  <span>Compact — half-page spacing</span>
                </label>
                <p className="text-muted-foreground">
                  Same payslip, sections, and figures. Compact tightens
                  spacing so an ordinary slip fits about half an A4 page.
                  Standard keeps the current layout.
                </p>
              </fieldset>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="displayAnnualTd1Deductions"
                  defaultChecked={settings.displayAnnualTd1Deductions}
                  disabled={pending}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">
                    Display annual TD1 deductions beneath PAYE
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">
                    Displays the annual tax deductions used to calculate PAYE
                    on the employee&apos;s payslip. This amount is not deducted
                    directly from the employee&apos;s salary.
                  </span>
                </span>
              </label>
              {lineDetailOptions.map((option) => (
                <label
                  key={option.key}
                  className="flex items-start gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name={`lineDetails.${option.key}`}
                    defaultChecked={settings.lineDetails[option.key]}
                    disabled={pending}
                    className="mt-1"
                  />
                  <span>
                    <span className="font-medium">{option.label}</span>
                    <span className="mt-0.5 block text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </label>
              ))}
              <p className="text-sm text-muted-foreground">
                These switches only hide the small print. The lines, amounts,
                and net pay stay the same, on past payslips too.
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="showSoftwareAttribution"
                  defaultChecked={settings.showSoftwareAttribution}
                  disabled={pending}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">
                    Show EdgeConnect attribution
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">
                    Printed outside the payslip. Turning it off leaves the
                    payslip figures and layout unchanged.
                  </span>
                </span>
              </label>
              <Button type="submit" variant="outline" disabled={pending}>
                {displayPending ? "Saving…" : "Save display preferences"}
              </Button>
            </form>
          </section>

          <section className="space-y-3">
            <SectionHeading>Quick actions</SectionHeading>
            <div className="flex flex-wrap gap-2">
              {settings.watermarkMode !== "default" ? (
                <form onSubmit={restoreAction}>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={pending}
                  >
                    Use default brand mark
                  </Button>
                </form>
              ) : null}
              {settings.customStorageKey &&
              settings.watermarkMode !== "custom" ? (
                <form onSubmit={modeAction}>
                  <input type="hidden" name="watermarkMode" value="custom" />
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={pending}
                  >
                    Use uploaded image
                  </Button>
                </form>
              ) : null}
              {settings.watermarkMode !== "none" ? (
                <form onSubmit={removeAction}>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={pending}
                  >
                    <Trash2 />
                    {removePending ? "Removing…" : "Remove background"}
                  </Button>
                </form>
              ) : null}
            </div>
          </section>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          You can view the current payslip background. Payroll manage access is
          required to change it.
        </p>
      )}
    </div>
  );
}
