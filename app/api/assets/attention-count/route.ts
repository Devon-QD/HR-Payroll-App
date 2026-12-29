import { NextResponse } from "next/server";

import { withRequestMemo } from "@/src/lib/request-memo";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getAttention } from "@/src/modules/assets/data/get-attention";
import { attentionCount } from "@/src/modules/assets/lib/attention";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRequestViewer } from "@/src/modules/inventory/data/get-requests";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" } as const;

/** How many things in Resources wait for the signed-in person (the number only), read when the Resources menu shows. */
export async function GET() {
  return withRequestMemo(async () => {
    if (!(await getUserCapabilities())) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers: NO_STORE });
    const [enabled, access, stock] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess(), getStockAccess()]);
    if (!enabled || (!access?.can("view") && !stock)) return NextResponse.json({ count: 0 }, { headers: NO_STORE });
    const { items } = await getAttention(await requireRequestViewer(), access, stock);
    return NextResponse.json({ count: attentionCount(items) }, { headers: NO_STORE });
  });
}
