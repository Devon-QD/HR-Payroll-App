import { describe, expect, it } from "vitest";

import {
  dutyGroupsFromCriteria,
  kpiLinesFromCriteria,
  mergeNarrativeWithCriteria,
  parseJobDescriptionDocumentCriteria,
} from "@/src/modules/hr/lib/job-description-form-sections";

describe("dutyGroupsFromCriteria", () => {
  it("maps headed duties and loose bullets", () => {
    expect(
      dutyGroupsFromCriteria([
        {
          id: "infra",
          criterionType: "DUTY",
          title: "Systems, Network and Infrastructure Administration",
          description:
            "Oversee computer systems and network devices.\nManage user accounts and access rights.",
        },
        {
          id: "related",
          criterionType: "DUTY",
          title: "Perform related duties as assigned",
          description: null,
        },
      ]),
    ).toEqual([
      {
        rowId: "infra",
        heading: "Systems, Network and Infrastructure Administration",
        bullets:
          "Oversee computer systems and network devices.\nManage user accounts and access rights.",
      },
      {
        rowId: "related",
        heading: "",
        bullets: "Perform related duties as assigned",
      },
    ]);
  });
});

describe("kpiLinesFromCriteria", () => {
  it("joins KPI titles one per line", () => {
    expect(
      kpiLinesFromCriteria([
        {
          id: "1",
          criterionType: "KEY_PERFORMANCE_INDICATOR",
          title: "User support requests resolved on time.",
          description: null,
        },
        {
          id: "2",
          criterionType: "KEY_PERFORMANCE_INDICATOR",
          title: "Backups monitored.",
          description: null,
        },
      ]),
    ).toBe(
      "User support requests resolved on time.\nBackups monitored.",
    );
  });
});

describe("mergeNarrativeWithCriteria", () => {
  it("folds leftover criterion types into the Word sections", () => {
    expect(
      mergeNarrativeWithCriteria({
        qualifications: "Bachelor’s Degree in Information Technology.",
        requiredExperience: "Five years’ ICT experience.",
        knowledgeSkillsAbilities: "Strong troubleshooting ability.",
        criteria: [
          {
            id: "q",
            criterionType: "QUALIFICATION",
            title: "Bachelor’s Degree in Information Technology.",
            description: null,
          },
          {
            id: "ksa",
            criterionType: "TECHNICAL_COMPETENCY",
            title: "Network administration",
            description: null,
          },
          {
            id: "other",
            criterionType: "OTHER",
            title: "Support Board meetings as required.",
            description: null,
          },
        ],
      }),
    ).toEqual({
      qualifications: "Bachelor’s Degree in Information Technology.",
      requiredExperience: "Five years’ ICT experience.",
      knowledgeSkillsAbilities:
        "Strong troubleshooting ability.\nNetwork administration",
      otherResponsibilities: "Support Board meetings as required.",
    });
  });
});

describe("parseJobDescriptionDocumentCriteria", () => {
  it("rebuilds duty groups and KPI lines from the Word form", () => {
    const formData = new FormData();
    formData.append("dutyGroupRowIds", "g1");
    formData.append("dutyHeading:g1", "User Support");
    formData.append(
      "dutyBullets:g1",
      "Provide technical support to staff.\nMaintain a helpdesk log.",
    );
    formData.append(
      "kpiLines",
      "ICT systems maintained with minimal downtime.\nAsset register kept current.",
    );

    expect(parseJobDescriptionDocumentCriteria(formData)).toEqual([
      {
        criterionType: "DUTY",
        title: "User Support",
        description:
          "Provide technical support to staff.\nMaintain a helpdesk log.",
        measurement: null,
        weight: 0,
        sortOrder: 1,
        isActive: true,
      },
      {
        criterionType: "KEY_PERFORMANCE_INDICATOR",
        title: "ICT systems maintained with minimal downtime.",
        description: null,
        measurement: null,
        weight: 0,
        sortOrder: 2,
        isActive: true,
      },
      {
        criterionType: "KEY_PERFORMANCE_INDICATOR",
        title: "Asset register kept current.",
        description: null,
        measurement: null,
        weight: 0,
        sortOrder: 3,
        isActive: true,
      },
    ]);
  });
});
