"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { QualificationUpdateRequestForm } from "@/src/modules/hr/components/employee-file-update-requests";

export function AskHrFileUpdate() {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Ask HR to update
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            You can add credentials and your ID yourself from the ⋯ menu. For
            anything else that is missing or out of date, send HR a request.
          </p>
        </div>
        <Button
          type="button"
          variant={open ? "outline" : "default"}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? "Cancel" : "Ask HR to update"}
        </Button>
      </div>

      {open ? <QualificationUpdateRequestForm embedded /> : null}
    </div>
  );
}
