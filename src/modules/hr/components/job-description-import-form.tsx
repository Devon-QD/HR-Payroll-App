"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  importJobDescriptions,
  type ImportJobDescriptionsFormState,
} from "@/src/modules/hr/actions/import-job-descriptions";

const initialState: ImportJobDescriptionsFormState = {
  status: "idle",
  message: "",
  results: [],
};

export function JobDescriptionImportForm() {
  const router = useRouter();
  const [fileCount, setFileCount] = useState(0);
  const [state, action, pending] = useActionState(
    importJobDescriptions,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [router, state]);

  return (
    <form action={action} className="space-y-3">
      <div>
        <FieldLabel htmlFor="jobDescriptionFiles">
          Upload Word job descriptions
        </FieldLabel>
        <FieldHint>
          Select every .docx file at once. Each file is matched to a position by
          job title and department, then added to the catalog you attach to
          contracts.
        </FieldHint>
        <input
          id="jobDescriptionFiles"
          name="files"
          type="file"
          multiple
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="mt-2 block w-full text-sm file:mr-3 file:border file:border-input file:bg-transparent file:px-3 file:py-1.5 file:text-sm"
          onChange={(event) => setFileCount(event.target.files?.length ?? 0)}
        />
      </div>
      <Button type="submit" disabled={pending || fileCount === 0}>
        <Upload />
        {pending
          ? "Importing…"
          : fileCount > 0
            ? `Import ${fileCount} file${fileCount === 1 ? "" : "s"}`
            : "Import files"}
      </Button>

      {state.results.length > 0 ? (
        <ul className="divide-y divide-border/70 rounded-xl border border-border/70">
          {state.results.map((row, index) => (
            <li key={`${row.fileName}-${index}`} className="px-3 py-2.5">
              <p className="text-sm font-medium">{row.fileName}</p>
              <p
                className={
                  row.status === "unmatched" || row.status === "invalid"
                    ? "mt-1 text-xs text-destructive"
                    : "mt-1 text-xs text-muted-foreground"
                }
              >
                {row.message}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
