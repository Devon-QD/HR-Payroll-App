import { describe, expect, it } from "vitest";

import { renderReference, validateScheme } from "@/src/modules/numbering/lib/numbering-format";
import {
  builtPattern,
  defaultSimpleFormat,
  describeFormat,
  simpleFormatFromConfig,
  simpleFormatToConfig,
  type SimpleFormat,
} from "@/src/modules/numbering/lib/simple-format";

const date = { year: 2026, month: 11, day: 3 };
const context = { date, typeCode: "BN", departmentCode: "HR", divisionCode: null };

function render(format: SimpleFormat, value = 49) {
  return renderReference(simpleFormatToConfig(format), value, context);
}

describe("simple number format", () => {
  it("builds BN/2026/049 by default, restarting each calendar year", () => {
    const format = defaultSimpleFormat("BN");
    const config = simpleFormatToConfig(format);
    expect(config.pattern).toBe("{PREFIX}/{YYYY}/{SEQ}");
    expect(config.resetPolicy).toBe("CALENDAR_YEAR");
    expect(validateScheme(config).errors).toEqual([]);
    expect(render(format)).toBe("BN/2026/049");
  });

  it("supports financial years, departments, separators and digits", () => {
    const format: SimpleFormat = {
      ...defaultSimpleFormat("ec"),
      year: "FINANCIAL",
      fyStartMonth: 10,
      fyFormat: "YYYY-YYYY",
      splitBy: "DEPARTMENT",
      separator: "-",
      digits: 4,
    };
    const config = simpleFormatToConfig(format);
    expect(config.pattern).toBe("{PREFIX}-{DEPT}-{FY}-{SEQ}");
    expect(config.prefix).toBe("EC");
    expect(config.scope).toBe("DEPARTMENT");
    expect(validateScheme(config).errors).toEqual([]);
    // 3 November 2026 is in the financial year that began 1 October 2026.
    expect(render(format)).toBe("EC-HR-2026-2027-0049");
  });

  it("never restarts without a year", () => {
    const format = { ...defaultSimpleFormat("LTR"), year: "NONE" as const };
    expect(simpleFormatToConfig(format).resetPolicy).toBe("CONTINUOUS");
    expect(render(format)).toBe("LTR/049");
  });

  it("every combination of choices passes the engine's checks", () => {
    for (const year of ["CALENDAR", "FINANCIAL", "NONE"] as const) {
      for (const separator of ["/", "-", "."] as const) {
        for (const splitBy of ["ORGANISATION", "DEPARTMENT", "LOCATION", "BRANCH", "PROJECT"] as const) {
          const config = simpleFormatToConfig({ ...defaultSimpleFormat("BN"), year, separator, splitBy });
          expect(validateScheme(config).errors, `${year} ${separator} ${splitBy}`).toEqual([]);
          const back = simpleFormatFromConfig(config);
          expect(back.format.splitBy).toBe(splitBy);
          expect(back.format.custom).toBeNull();
        }
      }
    }
  });

  it("reads a built format back into the same choices", () => {
    const format: SimpleFormat = { ...defaultSimpleFormat("BN"), year: "FINANCIAL", separator: ".", splitBy: "DEPARTMENT" };
    const back = simpleFormatFromConfig(simpleFormatToConfig(format));
    expect(back.simple).toBe(true);
    expect(back.format).toEqual({ ...format, fyStartMonth: 10 });
  });

  it("keeps a hand-typed pattern as custom, and flags formats the simple form cannot show", () => {
    const custom = simpleFormatToConfig({ ...defaultSimpleFormat("BN"), custom: "TURHC/{PREFIX}/{YYYY}/{SEQ}" });
    const back = simpleFormatFromConfig(custom);
    expect(back.format.custom).toBe("TURHC/{PREFIX}/{YYYY}/{SEQ}");
    expect(back.simple).toBe(true);
    expect(simpleFormatFromConfig({ ...custom, resetPolicy: "MONTHLY", pattern: "{PREFIX}/{YYYY}/{MM}/{SEQ}" }).simple).toBe(false);
    expect(simpleFormatFromConfig({ ...custom, suffix: "X" }).simple).toBe(false);
  });

  it("describes the format in plain words", () => {
    expect(describeFormat(defaultSimpleFormat("BN"))).toBe("Restarts every year");
    expect(describeFormat({ ...defaultSimpleFormat("BN"), year: "NONE", splitBy: "DEPARTMENT" })).toBe(
      "Never restarts · each department numbers separately",
    );
    expect(builtPattern({ year: "NONE", separator: "-", splitBy: "ORGANISATION" })).toBe("{PREFIX}-{SEQ}");
    expect(builtPattern({ year: "CALENDAR", separator: "/", splitBy: "PROJECT" })).toBe("{PREFIX}/{PROJECT}/{YYYY}/{SEQ}");
    expect(describeFormat({ ...defaultSimpleFormat("BN"), splitBy: "BRANCH" })).toBe("Restarts every year · each branch numbers separately");
  });
});
