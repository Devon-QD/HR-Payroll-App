"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { revealBackupPassphrase, type BackupPassphraseResult } from "@/src/modules/admin/actions/backup-passphrase";

/**
 * The backup passphrase, shown beside a download (or on its own, to restore).
 * It is fetched only when the window opens, hidden until asked for, and never
 * put in the downloaded file. Mount it fresh for each opening (a new key), so
 * nothing from the last one is shown.
 */
export function BackupPassphraseDialog({
  backupName,
  open,
  onOpenChange,
}: {
  /** The backup being downloaded; null when asked for on its own. */
  backupName: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [result, setResult] = useState<BackupPassphraseResult | null>(null);
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    revealBackupPassphrase(backupName).then(
      (next) => {
        if (!cancelled) setResult(next);
      },
      () => {
        if (!cancelled) setResult({ status: "error", message: "The passphrase couldn't be loaded. Try again." });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, backupName]);

  const passphrase = result?.status === "shown" ? result.passphrase : null;

  async function copy() {
    if (!passphrase) return;
    try {
      await navigator.clipboard.writeText(passphrase);
      setCopied(true);
      toast.success("Passphrase copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setVisible(true);
      toast.error("Copy failed. Select the passphrase and copy it instead.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="backup-passphrase-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4" />
            Backup passphrase
          </DialogTitle>
          <DialogDescription>
            {backupName
              ? "Your download has started. The file is locked; you need this passphrase to open or restore it."
              : "You need this passphrase to open or restore a backup made by this server."}
          </DialogDescription>
        </DialogHeader>

        {result === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : passphrase ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <code
                className="min-w-0 flex-1 rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs break-all select-all"
                data-testid="backup-passphrase-value"
              >
                {visible ? passphrase : "•".repeat(Math.min(passphrase.length, 32))}
              </code>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setVisible((value) => !value)}
                aria-label={visible ? "Hide passphrase" : "Show passphrase"}
                title={visible ? "Hide passphrase" : "Show passphrase"}
              >
                {visible ? <EyeOff /> : <Eye />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Save it in a password manager. Don&apos;t keep it in the same folder, drive or email as the backup: anyone with both can read
              everyone&apos;s records. This view is recorded in the audit trail.
            </p>
          </div>
        ) : result.status !== "shown" ? (
          <p className="text-sm text-muted-foreground" role={result.status === "error" ? "alert" : undefined}>
            {result.message}
          </p>
        ) : null}

        <DialogFooter>
          {passphrase ? (
            <Button type="button" onClick={copy} data-testid="backup-passphrase-copy">
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy passphrase"}
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
