import { describe, expect, it } from "vitest";

import {
  bandFor,
  effectiveWeights,
  isFinalRating,
  isGapFlagged,
  overallScore,
  parseRatingLabels,
  ratingGap,
  scoresByDepartment,
  suggestedFinalRating,
  validateFinalRatings,
  validateRatings,
} from "@/src/modules/appraisals/lib/appraisal-scoring";

describe("suggested final rating (70% supervisor + 30% employee)", () => {
  it("weights the supervisor at 70%", () => {
    expect(suggestedFinalRating(4, 2)).toBe(3.4);
    expect(suggestedFinalRating(3, 5)).toBe(3.6);
    expect(suggestedFinalRating(5, 5)).toBe(5);
    expect(suggestedFinalRating(1, 1)).toBe(1);
  });

  it("rounds to one decimal, halves up", () => {
    // 0.7*2 + 0.3*3 = 2.3; 0.7*4 + 0.3*5 = 4.3; 0.7*1 + 0.3*4 = 1.9
    expect(suggestedFinalRating(2, 3)).toBe(2.3);
    expect(suggestedFinalRating(4, 5)).toBe(4.3);
    expect(suggestedFinalRating(1, 4)).toBe(1.9);
  });
});

describe("gap flags", () => {
  it("flags gaps of 2 or more", () => {
    expect(isGapFlagged(5, 3)).toBe(true);
    expect(isGapFlagged(1, 3)).toBe(true);
    expect(isGapFlagged(4, 3)).toBe(false);
    expect(isGapFlagged(3, 3)).toBe(false);
    expect(ratingGap(2, 5)).toBe(3);
  });

  it("does not flag when a rating is missing", () => {
    expect(isGapFlagged(null, 5)).toBe(false);
    expect(ratingGap(4, null)).toBeNull();
  });
});

describe("bands", () => {
  it.each([
    [5, "OUTSTANDING"],
    [4.5, "OUTSTANDING"],
    [4.49, "EXCEEDS"],
    [3.5, "EXCEEDS"],
    [3.49, "MEETS"],
    [2.5, "MEETS"],
    [2.49, "NEEDS_IMPROVEMENT"],
    [1.5, "NEEDS_IMPROVEMENT"],
    [1.49, "UNSATISFACTORY"],
    [1, "UNSATISFACTORY"],
  ] as const)("%s is %s", (score, band) => {
    expect(bandFor(score)).toBe(band);
  });

  it("compares at two decimals, as shown", () => {
    expect(bandFor(4.4999)).toBe("OUTSTANDING");
  });
});

describe("weights", () => {
  it("splits by section weight, then question weight", () => {
    const w = effectiveWeights([
      { id: "a", section: "S1", sectionWeight: 2, weight: 1 },
      { id: "b", section: "S1", sectionWeight: 2, weight: 3 },
      { id: "c", section: "S2", sectionWeight: 1, weight: 1 },
    ]);
    expect(w.get("a")).toBeCloseTo((2 / 3) * (1 / 4));
    expect(w.get("b")).toBeCloseTo((2 / 3) * (3 / 4));
    expect(w.get("c")).toBeCloseTo(1 / 3);
    expect([...w.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("shares equally when every weight is zero", () => {
    const w = effectiveWeights([
      { id: "a", section: "S1", sectionWeight: 0, weight: 0 },
      { id: "b", section: "S2", sectionWeight: 0, weight: 0 },
    ]);
    expect(w.get("a")).toBeCloseTo(0.5);
    expect(w.get("b")).toBeCloseTo(0.5);
  });
});

describe("overall score", () => {
  it("is the weighted average of the final ratings with a band", () => {
    const result = overallScore([
      { id: "a", section: "S1", sectionWeight: 2, weight: 1, finalRating: 4 },
      { id: "b", section: "S1", sectionWeight: 2, weight: 1, finalRating: 3 },
      { id: "c", section: "S2", sectionWeight: 1, weight: 1, finalRating: 5 },
    ]);
    // S1 average 3.5 × 2/3 + S2 5 × 1/3 = 4.0
    expect(result).toEqual({ score: 4, band: "EXCEEDS" });
  });

  it("uses decimals in final ratings", () => {
    const result = overallScore([
      { id: "a", section: "S", sectionWeight: 1, weight: 1, finalRating: 3.4 },
      { id: "b", section: "S", sectionWeight: 1, weight: 1, finalRating: 3.7 },
    ]);
    expect(result).toEqual({ score: 3.55, band: "EXCEEDS" });
  });

  it("is null until every weighted question has a final rating", () => {
    expect(
      overallScore([
        { id: "a", section: "S", sectionWeight: 1, weight: 1, finalRating: 4 },
        { id: "b", section: "S", sectionWeight: 1, weight: 1, finalRating: null },
      ]),
    ).toBeNull();
    expect(overallScore([])).toBeNull();
  });

  it("ignores a zero-weight question without a rating", () => {
    expect(
      overallScore([
        { id: "a", section: "S", sectionWeight: 1, weight: 1, finalRating: 2 },
        { id: "b", section: "S", sectionWeight: 1, weight: 0, finalRating: null },
      ]),
    ).toEqual({ score: 2, band: "NEEDS_IMPROVEMENT" });
  });
});

describe("rating checks", () => {
  const entry = (rating: number | null, comment: string | null = null) => ({ questionId: "q", rating, comment, allowComment: true });

  it("needs a whole number from 1 to 5", () => {
    expect(validateRatings([entry(null)], { requireCommentAtExtremes: true }).q).toMatch(/Choose a rating/);
    expect(validateRatings([entry(6)], { requireCommentAtExtremes: true }).q).toMatch(/whole numbers/);
    expect(validateRatings([entry(2.5)], { requireCommentAtExtremes: true }).q).toMatch(/whole numbers/);
    expect(validateRatings([entry(3)], { requireCommentAtExtremes: true })).toEqual({});
  });

  it("needs a comment for a 1 or a 5", () => {
    expect(validateRatings([entry(1)], { requireCommentAtExtremes: true }).q).toMatch(/comment/);
    expect(validateRatings([entry(5, "  ")], { requireCommentAtExtremes: true }).q).toMatch(/comment/);
    expect(validateRatings([entry(5, "Led the audit")], { requireCommentAtExtremes: true })).toEqual({});
    expect(validateRatings([entry(5)], { requireCommentAtExtremes: false })).toEqual({});
  });

  it("final ratings take one decimal from 1.0 to 5.0", () => {
    expect(isFinalRating(3.4)).toBe(true);
    expect(isFinalRating(5)).toBe(true);
    expect(isFinalRating(3.45)).toBe(false);
    expect(isFinalRating(0.9)).toBe(false);
    expect(validateFinalRatings([{ questionId: "q", rating: null }]).q).toMatch(/final rating/);
    expect(validateFinalRatings([{ questionId: "q", rating: 5.1 }]).q).toMatch(/1.0 to 5.0/);
  });
});

describe("rating labels", () => {
  it("fills missing labels from the defaults", () => {
    const labels = parseRatingLabels([{ value: 3, label: "Solid", description: "Does the job" }]);
    expect(labels).toHaveLength(5);
    expect(labels[0]!.label).toBe("Unsatisfactory");
    expect(labels[2]).toEqual({ value: 3, label: "Solid", description: "Does the job" });
    expect(labels[4]!.label).toBe("Outstanding");
  });
});

describe("scores by department", () => {
  it("counts, averages and spreads bands per department", () => {
    const rows = scoresByDepartment([
      { department: "Finance", score: 4.6 },
      { department: "Finance", score: 3.0 },
      { department: "Admin", score: 2.0 },
      { department: null, score: 3.5 },
      { department: "Admin", score: null },
    ]);
    expect(rows.map((r) => r.department)).toEqual(["Admin", "Finance", "No department"]);
    const finance = rows.find((r) => r.department === "Finance")!;
    expect(finance.count).toBe(2);
    expect(finance.average).toBe(3.8);
    expect(finance.bands.OUTSTANDING).toBe(1);
    expect(finance.bands.MEETS).toBe(1);
  });
});
