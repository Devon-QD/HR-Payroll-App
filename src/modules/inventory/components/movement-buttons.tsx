import { ArrowLeftRight, PackageCheck, PackageMinus, SlidersHorizontal, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { canRecord } from "@/src/modules/inventory/components/movement-page";
import type { MovementKind } from "@/src/modules/inventory/lib/movements";

const BUTTONS: { kind: MovementKind; label: string; icon: typeof PackageCheck }[] = [
  { kind: "issue", label: "Issue", icon: PackageMinus },
  { kind: "receive", label: "Receive", icon: PackageCheck },
  { kind: "transfer", label: "Move", icon: ArrowLeftRight },
  { kind: "return", label: "Take back", icon: Undo2 },
  { kind: "adjust", label: "Correct", icon: SlidersHorizontal },
];

const HREF: Partial<Record<MovementKind, string>> = { adjust: "/assets/inventory/correct?kind=adjust" };

/** Links to the movement forms the viewer may use, optionally for one item. */
export function MovementButtons({
  access,
  itemId,
  categoryId,
  kinds = ["issue", "receive", "transfer", "return"],
  size = "default",
  primary = "issue",
}: {
  access: InventoryAccess;
  itemId?: string;
  /** The item's category, so only what may be done with that item shows. */
  categoryId?: string;
  kinds?: MovementKind[];
  size?: "default" | "sm";
  primary?: MovementKind | null;
}) {
  const allowed = BUTTONS.filter((b) => kinds.includes(b.kind) && canRecord(access, b.kind, categoryId));
  if (allowed.length === 0) return null;
  return (
    <>
      {allowed.map(({ kind, label, icon: Icon }) => (
        <Button
          key={kind}
          size={size}
          variant={kind === primary ? "default" : "outline"}
          nativeButton={false}
          render={<Link href={withItem(HREF[kind] ?? `/assets/inventory/${kind}`, itemId)} />}
        >
          <Icon data-icon="inline-start" />
          {label}
        </Button>
      ))}
    </>
  );
}

function withItem(href: string, itemId?: string): string {
  if (!itemId) return href;
  return `${href}${href.includes("?") ? "&" : "?"}item=${encodeURIComponent(itemId)}`;
}
