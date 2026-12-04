import { describe, expect, it } from "vitest";

import { parseTemplateInput, sectionPercents, starterTemplate, validateTemplate } from "@/src/modules/appraisals/lib/appraisal-template";

describe("appraisal templates", () => {
  it("the starter template is valid once named", () => {
    const t = { ...starterTemplate(), name: "Annual review 2026" };
    expect(validateTemplate(t)).toEqual({ errors: [], fieldErrors: {} });
  });

  it("parses the editor's JSON and trims text", () => {
    const parsed = parseTemplateInput(
      JSON.stringify({
        name: "  Staff review ",
        sections: [{ title: " Quality ", weight: "2", questions: [{ prompt: " Accurate work ", weight: 1, allowComment: false }] }],
      }),
    );
    expect(parsed?.name).toBe("Staff review");
    expect(parsed?.sections[0]?.title).toBe("Quality");
    expect(parsed?.sections[0]?.weight).toBe(2);
    expect(parsed?.sections[0]?.questions[0]).toMatchObject({ prompt: "Accurate work", allowComment: false });
    expect(parsed?.ratingLabels).toHaveLength(5);
    expect(parseTemplateInput("not json")).toBeNull();
    expect(parseTemplateInput({ name: "x" })).toBeNull();
  });

  it("needs a name, sections, questions and sensible weights", () => {
    const result = validateTemplate({
      name: "A",
      description: "",
      requireCommentAtExtremes: true,
      ratingLabels: starterTemplate().ratingLabels,
      sections: [
        { title: "", description: "", weight: -1, questions: [] },
        { title: "Two", description: "", weight: 0, questions: [{ prompt: "", guidance: "", weight: 0, allowComment: true }] },
      ],
    });
    expect(result.fieldErrors.name).toBeDefined();
    expect(result.fieldErrors["s0.title"]).toBeDefined();
    expect(result.fieldErrors["s0.weight"]).toBeDefined();
    expect(result.fieldErrors["s1.q0.prompt"]).toBeDefined();
    expect(result.errors).toContain("Section 1: add at least one question.");
    expect(result.errors).toContain("At least one section needs a weight above 0.");
  });

  it("shows each section's share", () => {
    expect(sectionPercents([{ weight: 2 }, { weight: 1 }, { weight: 1 }])).toEqual([50, 25, 25]);
    expect(sectionPercents([{ weight: 0 }])).toEqual([0]);
  });
});
