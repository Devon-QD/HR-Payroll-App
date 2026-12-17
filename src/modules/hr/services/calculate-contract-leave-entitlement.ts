import { Prisma } from "@/generated/prisma/client";
import { calculateContractLeaveEntitlementDays } from "@/src/modules/hr/lib/contract-leave-entitlement";

export { calculateContractLeaveEntitlementDays } from "@/src/modules/hr/lib/contract-leave-entitlement";

export function calculateContractLeaveEntitlement({
  annualEntitlement,
  contractStart,
  contractEnd,
  prorate,
  prorateFinalYear = false,
  partMonths,
}: {
  annualEntitlement: Prisma.Decimal | number | string;
  contractStart: Date;
  contractEnd: Date;
  prorate: boolean;
  prorateFinalYear?: boolean;
  partMonths?: "WHOLE_MONTH" | "BY_DAYS";
}): Prisma.Decimal {
  return new Prisma.Decimal(
    calculateContractLeaveEntitlementDays({
      annualEntitlement: Number(annualEntitlement),
      contractStart,
      contractEnd,
      prorate,
      prorateFinalYear,
      partMonths,
    }),
  );
}
