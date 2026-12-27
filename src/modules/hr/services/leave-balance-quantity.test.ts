import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";

describe("what a request takes from its balance", () => {
  it("is every day when nothing is extended", () => {
    expect(balanceQuantity({ requestedQuantity: new Prisma.Decimal(5), extendedQuantity: null, ownBalanceQuantity: null }).toString()).toBe("5");
  });
  it("leaves out extended sick days", () => {
    expect(balanceQuantity({ requestedQuantity: new Prisma.Decimal(10), extendedQuantity: new Prisma.Decimal(7.5), ownBalanceQuantity: null }).toString()).toBe("2.5");
    expect(balanceQuantity({ requestedQuantity: new Prisma.Decimal(4), extendedQuantity: new Prisma.Decimal(4), ownBalanceQuantity: null }).toString()).toBe("0");
  });
});
