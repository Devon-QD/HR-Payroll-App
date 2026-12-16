"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";

import { Drawer } from "@/src/components/app/overlays/drawer";

/**
 * The quick view's drawer. Open while `?person=` is in the URL; closing it
 * goes back to the list as it was, without a scroll jump.
 */
export function PersonQuickViewShell({
  closeHref,
  title,
  description,
  leading,
  footer,
  children,
}: {
  closeHref: string;
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open) router.replace(closeHref, { scroll: false });
      }}
      title={title}
      description={description}
      leading={leading}
      footer={footer}
    >
      <div data-testid="person-quick-view">{children}</div>
    </Drawer>
  );
}
