import { describe, expect, it } from "vitest";

import { pickRichestMatchingJobDescription } from "@/src/modules/hr/lib/resolve-complete-job-description";

describe("pickRichestMatchingJobDescription", () => {
  it("replaces a title-only stub with the matching uploaded document", () => {
    const stub = {
      id: "stub",
      title: "Manager , Project and Construction",
      summary: null,
      positionPurpose: null,
      qualifications: null,
      requiredExperience: null,
      workingConditions: null,
      decisionMakingAuthority: null,
      knowledgeSkillsAbilities: null,
      confidentiality: null,
      criteria: [],
    };
    const complete = {
      id: "complete",
      title: "Manager Projects and Construction",
      summary: "Leads project delivery.",
      positionPurpose: null,
      qualifications: null,
      requiredExperience: null,
      workingConditions: null,
      decisionMakingAuthority: null,
      knowledgeSkillsAbilities: null,
      confidentiality: null,
      criteria: [{ id: "1" }, { id: "2" }],
    };

    expect(
      pickRichestMatchingJobDescription(stub, [stub, complete]).id,
    ).toBe("complete");
  });
});
