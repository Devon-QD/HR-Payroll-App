import { describe, expect, it } from "vitest";

import {
  applyLiveReportingLines,
  buildJobDescriptionDocument,
  formatReportingLineLabel,
  groupDutyBlocks,
  splitNarrativeLines,
} from "@/src/modules/hr/lib/job-description-document";

describe("splitNarrativeLines", () => {
  it("strips bullets and blank lines", () => {
    expect(
      splitNarrativeLines("• ICT Technician\n\n- Clerical Assistant\n"),
    ).toEqual(["ICT Technician", "Clerical Assistant"]);
  });
});

describe("groupDutyBlocks", () => {
  it("uses titles as group headings when descriptions are present", () => {
    expect(
      groupDutyBlocks([
        {
          criterionType: "DUTY",
          title: "Systems, Network and Infrastructure Administration",
          description:
            "Oversee computer systems and network devices.\nManage user accounts and access rights.",
        },
        {
          criterionType: "DUTY",
          title: "Perform related duties as assigned",
          description: null,
        },
      ]),
    ).toEqual([
      {
        heading: "Systems, Network and Infrastructure Administration",
        items: [
          "Oversee computer systems and network devices.",
          "Manage user accounts and access rights.",
        ],
      },
      {
        heading: null,
        items: ["Perform related duties as assigned"],
      },
    ]);
  });

  it("groups title-only section headings with following duty bullets", () => {
    expect(
      groupDutyBlocks([
        {
          criterionType: "DUTY",
          title: "Strategic Project Planning and Departmental Leadership",
          description: null,
        },
        {
          criterionType: "DUTY",
          title:
            "Lead the Projects and Construction Department in the planning and execution of TURHC’s housing developments.",
          description: null,
        },
        {
          criterionType: "DUTY",
          title:
            "Advise the General Manager on project readiness and technical feasibility.",
          description: null,
        },
        {
          criterionType: "DUTY",
          title: "Project Development, Design and Technical Coordination",
          description: null,
        },
        {
          criterionType: "DUTY",
          title:
            "Coordinate the development of project briefs, scope documents and technical specifications.",
          description: null,
        },
      ]),
    ).toEqual([
      {
        heading: "Strategic Project Planning and Departmental Leadership",
        items: [
          "Lead the Projects and Construction Department in the planning and execution of TURHC’s housing developments.",
          "Advise the General Manager on project readiness and technical feasibility.",
        ],
      },
      {
        heading: "Project Development, Design and Technical Coordination",
        items: [
          "Coordinate the development of project briefs, scope documents and technical specifications.",
        ],
      },
    ]);
  });
});

describe("buildJobDescriptionDocument", () => {
  it("renders the Word JD section order and header fields", () => {
    const document = buildJobDescriptionDocument({
      organizationName: "Tobago Urban & Rural Housing Corporation",
      departmentName: "Finance & Administration",
      jobTitle: "Senior ICT Officer",
      subDepartment: "Information and Communications Technology Unit",
      reportsTo: "Manager, Finance & Administration",
      headOfDepartment: "Manager, Finance & Administration",
      supervisoryResponsibility: "ICT Technician\nClerical Assistant",
      summary:
        "The Senior ICT Officer is responsible for leading the ICT function.",
      positionPurpose:
        "The Senior ICT Officer is responsible for leading the ICT function.",
      qualifications:
        "A Bachelor’s Degree in Information Technology or a related discipline.",
      requiredExperience:
        "At least five (5) years’ progressive experience in ICT support.",
      workingConditions:
        "Office-based role with regular movement throughout TURHC’s offices.",
      decisionMakingAuthority:
        "Prioritizes routine ICT support requests.\nDoes not commit TURHC to expenditure without approval.",
      knowledgeSkillsAbilities:
        "Strong ability to troubleshoot hardware and software issues.",
      confidentiality:
        "The incumbent is required to maintain the highest standards of confidentiality.",
      revisionsNote: null,
      criteria: [
        {
          criterionType: "DUTY",
          title: "User Support, Training and Service Desk Coordination",
          description:
            "Provide technical support to staff.\nMaintain a helpdesk or issue log.",
        },
        {
          criterionType: "KEY_PERFORMANCE_INDICATOR",
          title:
            "ICT systems maintained with minimal avoidable downtime.",
          description: null,
        },
      ],
    });

    expect(document.organizationName).toBe(
      "Tobago Urban & Rural Housing Corporation",
    );
    expect(document.issuerName).toBe("Human Resources Department");
    expect(document.metaRows.map((row) => row.label)).toEqual([
      "Job Title",
      "Department",
      "Sub-Department",
      "Reports to",
      "Head of Department",
      "Supervision Provided to",
    ]);
    expect(
      document.metaRows.find((row) => row.label === "Supervision Provided to")
        ?.value,
    ).toEqual(["ICT Technician", "Clerical Assistant"]);
    expect(document.sections.map((section) => section.title)).toEqual([
      "Job Summary",
      "Primary Duties & Responsibilities",
      "Key Performance Indicators",
      "Working Conditions",
      "Decision-Making Authority",
      "Qualifications & Experience",
      "Knowledge, Skills and Abilities",
      "Confidentiality, Ethics and Conduct",
      "Revisions",
    ]);
    expect(document.sections[0]?.paragraphs).toEqual([
      "The Senior ICT Officer is responsible for leading the ICT function.",
    ]);
    expect(document.sections.at(-1)?.paragraphs[0]).toContain(
      "Tobago Urban & Rural Housing Corporation",
    );
  });
});

describe("formatReportingLineLabel", () => {
  it("appends the manager department when the title is generic", () => {
    expect(
      formatReportingLineLabel("Manager", "Finance and Administration"),
    ).toBe("Manager, Finance and Administration");
  });

  it("keeps a title that already names the department", () => {
    expect(
      formatReportingLineLabel(
        "Manager, Finance and Administration",
        "Finance and Administration",
      ),
    ).toBe("Manager, Finance and Administration");
  });
});

describe("applyLiveReportingLines", () => {
  it("uses the live org chart over stored Word reporting text", () => {
    const applied = applyLiveReportingLines(
      {
        organizationName: "Tobago Urban & Rural Housing Corporation",
        departmentName: "Finance & Administration",
        jobTitle: "ICT Officer",
        subDepartment: "Information and Communications Technology Unit",
        reportsTo: "Stored manager",
        headOfDepartment: "Stored head",
        supervisoryResponsibility: "ICT Technician\nClerical Assistant",
        summary: "Summary",
        positionPurpose: null,
        qualifications: null,
        requiredExperience: null,
        workingConditions: null,
        decisionMakingAuthority: null,
        knowledgeSkillsAbilities: null,
        confidentiality: null,
        revisionsNote: null,
        criteria: [],
      },
      {
        positionTitle: "Senior ICT Officer",
        departmentName: "Information and Communication Technology",
        subDepartmentName: null,
        reportsToTitle: "Manager",
        reportsToDepartmentName: "Finance and Administration",
        headOfDepartmentTitle: "Manager",
        headOfDepartmentDepartmentName: "Finance and Administration",
        directReportTitles: [],
      },
    );

    expect(applied.jobTitle).toBe("ICT Officer");
    expect(applied.departmentName).toBe(
      "Information and Communication Technology",
    );
    expect(applied.subDepartment).toBe(
      "Information and Communications Technology Unit",
    );
    expect(applied.reportsTo).toBe("Manager, Finance and Administration");
    expect(applied.headOfDepartment).toBe(
      "Manager, Finance and Administration",
    );
    expect(applied.supervisoryResponsibility).toBe(
      "ICT Technician\nClerical Assistant",
    );
  });

  it("keeps an independently selected head of department", () => {
    const applied = applyLiveReportingLines(
      {
        organizationName: "TURHC",
        departmentName: "Stored",
        jobTitle: "Stored",
        subDepartment: "Stored unit",
        reportsTo: "Stored manager",
        headOfDepartment: "Stored head",
        supervisoryResponsibility: "Stored report",
        summary: null,
        positionPurpose: null,
        qualifications: null,
        requiredExperience: null,
        workingConditions: null,
        decisionMakingAuthority: null,
        knowledgeSkillsAbilities: null,
        confidentiality: null,
        revisionsNote: null,
        criteria: [],
      },
      {
        positionTitle: "Senior ICT Officer",
        departmentName: "Information and Communication Technology",
        subDepartmentName: "Digital Services",
        reportsToTitle: "Manager",
        reportsToDepartmentName: "Finance and Administration",
        headOfDepartmentTitle: "General Manager",
        headOfDepartmentDepartmentName: null,
        directReportTitles: ["ICT Technician"],
      },
    );

    expect(applied.subDepartment).toBe("Digital Services");
    expect(applied.reportsTo).toBe("Manager, Finance and Administration");
    expect(applied.headOfDepartment).toBe("General Manager");
    expect(applied.supervisoryResponsibility).toBe("ICT Technician");
  });
});

describe("buildJobDescriptionDocument duplicates", () => {
  it("drops duplicate duty lines", () => {
    const document = buildJobDescriptionDocument({
      organizationName: "TURHC",
      departmentName: "Finance and Administration",
      jobTitle: "Business Operations Assistant I (BOA I)",
      subDepartment: null,
      reportsTo: null,
      headOfDepartment: null,
      supervisoryResponsibility: null,
      summary: "Administrative support.",
      positionPurpose: null,
      qualifications: null,
      requiredExperience: null,
      workingConditions: null,
      decisionMakingAuthority: null,
      knowledgeSkillsAbilities: null,
      confidentiality: null,
      revisionsNote: null,
      criteria: [
        {
          criterionType: "DUTY",
          title: "Screen incoming mail",
          description: null,
        },
        {
          criterionType: "DUTY",
          title: "Screen incoming mail",
          description: null,
        },
      ],
    });

    const duties = document.sections.find(
      (section) => section.title === "Primary Duties & Responsibilities",
    );
    expect(duties?.blocks).toEqual([
      { heading: null, items: ["Screen incoming mail"] },
    ]);
  });
});
