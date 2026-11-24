import { describe, expect, it } from "vitest";

import {
  htmlToPlainLines,
  parseJobDescriptionFromLines,
  parsedWordJobDescriptionHasContent,
} from "@/src/modules/hr/lib/job-description-word-parse";

const SAMPLE_HTML = `
  <h1>Job Description</h1>
  <table>
    <tr><td>Job Title</td><td>Senior ICT Officer</td></tr>
    <tr><td>Department</td><td>Finance and Administration</td></tr>
    <tr><td>Reports to</td><td>Manager, Finance and Administration</td></tr>
    <tr><td>Supervision Provided to</td><td>ICT Support Officer</td></tr>
  </table>
  <h2>Job Summary</h2>
  <p>The Senior ICT Officer maintains TURHC systems and user support.</p>
  <h2>Primary Duties &amp; Responsibilities</h2>
  <p>ICT Planning, Policy and Governance</p>
  <ul>
    <li>Assist with ICT plans and policies.</li>
    <li>Prepare ICT reports for management.</li>
  </ul>
  <p>User Support</p>
  <ul>
    <li>Coordinate technical support for staff.</li>
  </ul>
  <h2>Key Performance Indicators</h2>
  <ul>
    <li>Systems maintained with minimal downtime.</li>
    <li>Support requests resolved within agreed timelines.</li>
  </ul>
  <h2>Qualifications &amp; Experience</h2>
  <ul>
    <li>Bachelor's Degree in Computer Science or a related discipline.</li>
  </ul>
  <h2>Knowledge, Skills and Abilities</h2>
  <ul>
    <li>Practical knowledge of networks, backups and user support.</li>
  </ul>
  <h2>Confidentiality, Ethics and Conduct</h2>
  <p>Handle confidential corporate and employee information with integrity.</p>
  <h2>Revisions</h2>
  <p>Management reserves the right to amend this job description.</p>
`;

describe("htmlToPlainLines", () => {
  it("turns Word tables and lists into labelled lines", () => {
    const lines = htmlToPlainLines(SAMPLE_HTML);
    expect(lines).toContain("Job Title: Senior ICT Officer");
    expect(lines).toContain("• Assist with ICT plans and policies.");
  });
});

describe("parseJobDescriptionFromLines", () => {
  it("extracts catalog fields from a TURHC-style job description", () => {
    const parsed = parseJobDescriptionFromLines(htmlToPlainLines(SAMPLE_HTML));

    expect(parsed.jobTitle).toBe("Senior ICT Officer");
    expect(parsed.departmentName).toBe("Finance and Administration");
    expect(parsed.reportsTo).toBe("Manager, Finance and Administration");
    expect(parsed.supervisoryResponsibility).toBe("ICT Support Officer");
    expect(parsed.summary).toContain("maintains TURHC systems");
    expect(parsed.dutyGroups).toEqual([
      {
        heading: "ICT Planning, Policy and Governance",
        items: [
          "Assist with ICT plans and policies.",
          "Prepare ICT reports for management.",
        ],
      },
      {
        heading: "User Support",
        items: ["Coordinate technical support for staff."],
      },
    ]);
    expect(parsed.kpis).toHaveLength(2);
    expect(parsed.qualifications).toContain("Bachelor's Degree");
    expect(parsed.knowledgeSkillsAbilities).toContain("networks");
    expect(parsed.confidentiality).toContain("confidential");
    expect(parsedWordJobDescriptionHasContent(parsed)).toBe(true);
  });

  it("falls back to the file name when the document has no job title", () => {
    const parsed = parseJobDescriptionFromLines(
      ["Job Summary", "Supports the finance function."],
      "JD Accounts Officer.docx",
    );

    expect(parsed.jobTitle).toBe("Accounts Officer");
    expect(parsed.summary).toBe("Supports the finance function.");
  });
});
