import { cache } from "react";

import { prisma } from "@/lib/prisma";
import {
  parseWorkforceStatutoryDefaults,
  WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE,
  type WorkforceStatutoryDefaults,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

/**
 * Organisation's statutory defaults per workforce category. Falls back to
 * the built-in default (BOARD → PAYE only) when the setting row is missing.
 */
export const getWorkforceStatutoryDefaults = cache(
  async (organizationId: string): Promise<WorkforceStatutoryDefaults> => {
    const row = await prisma.domainSetting.findUnique({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE,
        },
      },
      select: { value: true, status: true },
    });

    return parseWorkforceStatutoryDefaults(
      row && row.status === "ACTIVE" ? row.value : null,
    );
  },
);
