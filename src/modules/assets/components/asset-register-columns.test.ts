import { describe, expect, it } from "vitest";

import { parseRegisterColumns } from "@/src/modules/assets/components/asset-register-columns";

describe("parseRegisterColumns", () => {
  it("keeps known columns in their fixed order", () => {
    expect(parseRegisterColumns('["serial","category"]')).toEqual(["category", "serial"]);
  });

  it("drops unknown values and survives bad input", () => {
    expect(parseRegisterColumns('["category","nope"]')).toEqual(["category"]);
    expect(parseRegisterColumns("not json")).toEqual([]);
    expect(parseRegisterColumns('{"category":true}')).toEqual([]);
    expect(parseRegisterColumns(null)).toEqual([]);
  });
});
