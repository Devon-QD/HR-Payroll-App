"use client";

import { Printer, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { closePrintView } from "@/src/lib/close-print-view";

export function DocumentPrintToolbar({ closeHref, blocked }: { closeHref: string; blocked: boolean }) {
  return (
    <div className="mx-auto flex max-w-[210mm] justify-end gap-2 px-4 py-4 print:hidden">
      <Button type="button" variant="outline" disabled={blocked} onClick={() => window.print()} data-testid="document-print">
        <Printer />
        Print or save as PDF
      </Button>
      <Button type="button" variant="ghost" onClick={() => closePrintView(closeHref)}>
        <X />
        Close
      </Button>
    </div>
  );
}
