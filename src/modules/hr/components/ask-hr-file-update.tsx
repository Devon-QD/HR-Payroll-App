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
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Ask HR to update
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            You cannot edit these records yourself. Send a request if something
            is missing or out of date.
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
