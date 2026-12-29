import { redirect } from "next/navigation";

import { stockRegisterHref } from "@/src/modules/assets/lib/all-items";

/** The Stock register is part of All items now; old links and bookmarks open the same supplies there. */
export default async function StockRegisterRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = Object.fromEntries(Object.entries(await searchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
  redirect(stockRegisterHref(params));
}
