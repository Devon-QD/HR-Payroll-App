import type { ReactNode } from "react";
import { ClipboardList } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import type { RequestViewer } from "@/src/modules/inventory/data/get-requests";

/** Stock request pages: inside Inventory for people who see stock, on their own for everyone else. */
export function RequestsFrame({ viewer, title, description, actions, children }: { viewer: RequestViewer; title: string; description: string; actions?: ReactNode; children: ReactNode }) {
  if (viewer.inventory) {
    return (
      <InventoryFrame access={viewer.inventory} current="requests" title={title} description={description} icon={ClipboardList} actions={actions}>
        {children}
      </InventoryFrame>
    );
  }
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader title={title} description={description} icon={ClipboardList} actions={actions} />
      <div className="grid gap-5">{children}</div>
    </PageShell>
  );
}
