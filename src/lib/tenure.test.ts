import { describe, expect, it } from "vitest";

import { formatTenure } from "./tenure";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("formatTenure", () => {
  it("formats years and months", () => {
    expect(formatTenure(d("2022-03-03"), d("2026-12-01"))).toBe("4 yrs 8 mths");
    expect(formatTenure(d("2022-03-01"), d("2026-12-01"))).toBe("4 yrs 9 mths");
  });

  it("uses singular units", () => {
    expect(formatTenure(d("2025-11-01"), d("2026-12-01"))).toBe("1 yr 1 mth");
    expect(formatTenure(d("2025-12-01"), d("2026-12-01"))).toBe("1 yr");
  });

  it("handles short and future starts", () => {
    expect(formatTenure(d("2026-11-20"), d("2026-12-01"))).toBe("Less than a month");
    expect(formatTenure(d("2027-01-05"), d("2026-12-01"))).toBe("Starts later");
  });
});
