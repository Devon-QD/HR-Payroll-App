import { describe, expect, it } from "vitest";

import { pickCorrectionLinks } from "@/src/modules/workflow/lib/leave-correction-links";

const requests = [
  { id: "old", requestNumber: "LR-1" },
  { id: "new", requestNumber: null },
];

describe("pickCorrectionLinks", () => {
  it("links both ways when both requests exist", () => {
    expect(pickCorrectionLinks({ resubmissionOfId: "old", resubmittedAsId: "new", requests })).toEqual({
      resubmissionOf: { id: "old", requestNumber: "LR-1" },
      resubmittedAs: { id: "new", requestNumber: null },
    });
  });

  it("leaves out a link whose request is gone, and a request that was never corrected", () => {
    expect(pickCorrectionLinks({ resubmissionOfId: "deleted", resubmittedAsId: null, requests })).toEqual({
      resubmissionOf: null,
      resubmittedAs: null,
    });
  });
});
