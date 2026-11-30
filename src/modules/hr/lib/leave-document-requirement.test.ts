import { describe, expect, it } from "vitest";

import { isLeaveDocumentRequired } from "./leave-document-requirement";

describe("isLeaveDocumentRequired", () => {
  it("is false when the leave type does not require documents", () => {
    expect(
      isLeaveDocumentRequired({
        requiresDocument: false,
        documentRequiredAfter: 2,
        requestedQuantity: 10,
      }),
    ).toBe(false);
  });

  it("requires docs when threshold is null (always)", () => {
    expect(
      isLeaveDocumentRequired({
        requiresDocument: true,
        documentRequiredAfter: null,
        requestedQuantity: 1,
      }),
    ).toBe(true);
  });

  it("allows up to threshold days without docs (after = 2 → qty 2 ok)", () => {
    expect(
      isLeaveDocumentRequired({
        requiresDocument: true,
        documentRequiredAfter: 2,
        requestedQuantity: 1,
      }),
    ).toBe(false);
    expect(
      isLeaveDocumentRequired({
        requiresDocument: true,
        documentRequiredAfter: 2,
        requestedQuantity: 2,
      }),
    ).toBe(false);
  });

  it("requires docs when calculated quantity exceeds threshold", () => {
    expect(
      isLeaveDocumentRequired({
        requiresDocument: true,
        documentRequiredAfter: 2,
        requestedQuantity: 3,
      }),
    ).toBe(true);
  });

  it("treats Fri+Mon sandwich quantity (4) as requiring docs after 2", () => {
    expect(
      isLeaveDocumentRequired({
        requiresDocument: true,
        documentRequiredAfter: "2",
        requestedQuantity: "4",
      }),
    ).toBe(true);
  });
});
