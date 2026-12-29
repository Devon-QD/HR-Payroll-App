import { describe, expect, it } from "vitest";

import { problemColumn } from "@/src/lib/list-grid";
import { ASSET_LIST_COLUMNS } from "@/src/modules/assets/lib/asset-list";
import { ITEM_LIST_COLUMNS } from "@/src/modules/inventory/lib/item-list";

describe("which box a problem is about", () => {
  it.each([
    ['Date bought: "31/02/2026" is not a date. Use DD/MM/YYYY.', { purchaseDate: "31/02/2026" }, "purchaseDate"],
    ['"abc" is not an amount.', { manufacturer: "Dell", purchaseCost: "abc" }, "purchaseCost"],
    ["Say what kind of asset it is.", {}, "kind"],
    ["The same serial number as line 2.", { serialNumber: "S1" }, "serialNumber"],
    ["How many: use a whole number from 1 to 100.", { quantity: "0" }, "quantity"],
    ["You can add assets only to the registers you manage.", { kind: "Laptops" }, null],
  ])("assets: %s", (problem, cells, key) => {
    expect(problemColumn(problem, cells as Record<string, string>, ASSET_LIST_COLUMNS)).toBe(key);
  });

  it.each([
    ['In stock now: "lots" is not a number.', { openingQuantity: "lots" }, "openingQuantity"],
    ['There is no unit called "Bag".', { unit: "Bag" }, "unit"],
    ["Say what it is counted in.", {}, "unit"],
    ["Say where the stock is.", {}, "location"],
    ["The same barcode as line 1.", { barcode: "1" }, "barcode"],
  ])("stock: %s", (problem, cells, key) => {
    expect(problemColumn(problem, cells as Record<string, string>, ITEM_LIST_COLUMNS)).toBe(key);
  });
});
