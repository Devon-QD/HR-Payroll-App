import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import {
  JobCriterionType,
  JobDescriptionStatus,
  PrismaClient,
} from "../generated/prisma/client";
import { formatReportingLineLabel } from "../src/modules/hr/lib/job-description-document";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required.");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const DUTY_GROUPS: Array<{ title: string; items: string[] }> = [
  {
    title: "Strategic Financial Management and Department Leadership",
    items: [
      "Lead the Finance and Administration Department in accordance with TURHC's strategic objectives, approved organisational structure, policies and Board directives.",
      "Advise the General Manager and senior management on financial planning, affordability, funding requirements, budgetary risks, cash flow, expenditure control and financial sustainability.",
      "Develop and implement financial management systems, administrative procedures and reporting tools that support efficient corporate operations and sound decision-making.",
      "Coordinate the work of the Finance, ICT and Administration support functions to ensure that TURHC has reliable internal services for daily operations and major housing development programmes.",
    ],
  },
  {
    title: "Budgeting, Financial Planning and Reporting",
    items: [
      "Lead the preparation of annual budgets, revised estimates, cash flow forecasts, departmental budget submissions and financial plans for approval by the General Manager and Board of Directors.",
      "Monitor approved budgets against actual expenditure and revenue, identify variances, and recommend corrective action to ensure prudent financial management.",
      "Prepare, review and submit monthly, quarterly and annual financial reports, management accounts, budget performance reports and financial briefs as required.",
      "Support funding requests, subvention releases, project financing submissions and financial justifications to the Division of Housing, Settlements and Public Utilities and other approving authorities.",
    ],
  },
  {
    title: "Accounting Operations and Internal Controls",
    items: [
      "Oversee accounting operations including payment processing, receivables, payables, reconciliations, journal entries, payroll inputs, statutory deductions and maintenance of the general ledger.",
      "Ensure that all financial transactions are properly authorized, accurately recorded, supported by appropriate documentation and processed in a timely manner.",
      "Develop, implement and monitor internal control systems for cash management, expenditure, revenue collection, asset control, banking, petty cash, cheque/EFT processing and financial records.",
      "Ensure proper segregation of duties, approval workflows and document retention practices to reduce the risk of error, fraud, duplication, unauthorized expenditure or poor accountability.",
    ],
  },
  {
    title: "Revenue, Cash Flow, Subventions and Financial Sustainability",
    items: [
      "Manage cash flow planning to ensure that TURHC can meet operational commitments, project obligations, payroll, statutory payments and supplier/contractor obligations.",
      "Monitor revenue from housing sales, land sales, estate management activities, rentals, fees, recoveries and other approved income streams.",
      "Support the development of systems to strengthen TURHC's long-term financial sustainability and reduce reliance on subventions where commercially feasible.",
      "Provide financial input into feasibility studies, project costings, payment schedules, development models, investment proposals and financial risks associated with housing projects.",
    ],
  },
  {
    title: "Procurement, Contract and Project Finance Support",
    items: [
      "Work closely with the Procurement and Contracts Department to confirm budget availability, funding sources, financial approvals and payment arrangements for procurements and contracts.",
      "Review payment certificates, invoices, contract payment schedules, retention arrangements, advance payments, variation cost implications and financial commitments before processing or recommending payment.",
      "Ensure that financial commitments arising from procurement and contract activities are properly captured, monitored and reported.",
      "Participate in relevant committees, meetings or reviews where financial input is required, including procurement, project finance, audit, risk and investment matters.",
    ],
  },
  {
    title: "Administration, Office Management and Corporate Support Services",
    items: [
      "Oversee general administration, office support services, reception/clerical support, document flow, records coordination, office supplies, fleet/courier support and sanitation/office upkeep functions assigned to the department.",
      "Ensure that administrative systems support professional service delivery, good records management, timely communication and efficient movement of correspondence and documents.",
      "Coordinate policies and procedures for administrative support, filing, office asset use, stationery control, meeting support, internal requests and general office operations.",
      "Ensure that administrative support staff understand their duties, performance expectations, confidentiality obligations and customer service standards.",
    ],
  },
  {
    title: "ICT Oversight and Digital Systems Support",
    items: [
      "Provide managerial oversight of the ICT function through the Senior ICT Officer to ensure reliable ICT support, systems availability, data security, digital records and user support across TURHC.",
      "Support the implementation of financial management systems, HR/administrative platforms, records systems and other digital tools required for improved corporate efficiency.",
      "Ensure that ICT plans, policies and service priorities are aligned with TURHC's operational needs, cybersecurity expectations and records management requirements.",
      "Escalate ICT risks, system failures, data protection issues and digital transformation needs to the General Manager with appropriate recommendations.",
    ],
  },
  {
    title: "Audit, Risk, Compliance and Governance",
    items: [
      "Coordinate with the Internal Auditor, external auditors, Board Committees and relevant stakeholders to support audits, financial reviews, risk assessments and corrective action plans.",
      "Ensure timely preparation of schedules, reconciliations, records, explanations and supporting documents required for internal and external audit purposes.",
      "Maintain awareness of applicable legislation, accounting standards, tax/statutory requirements, public sector financial procedures and corporate governance expectations affecting TURHC.",
      "Develop and monitor controls to support transparency, accountability, value for money, proper record keeping and responsible stewardship of public funds and corporate resources.",
    ],
  },
  {
    title: "Staff Management and Performance Supervision",
    items: [
      "Supervise, coach and evaluate staff within the Finance and Administration Department, including finance, ICT and administrative support personnel.",
      "Assign duties, review work outputs, monitor deadlines and ensure that staff performance aligns with departmental objectives and approved standards.",
      "Identify training needs, recommend capacity-building initiatives and support succession planning within the department.",
      "Promote a professional culture of accuracy, confidentiality, responsiveness, teamwork, accountability and ethical conduct.",
    ],
  },
  {
    title: "Reporting and Stakeholder Support",
    items: [
      "Prepare reports, briefing notes, financial analyses, Board papers, committee papers and other management submissions as required by the General Manager or Board of Directors.",
      "Provide timely financial advice and administrative information to support corporate planning, policy development, staffing decisions, project implementation and operational decision-making.",
      "Represent the Finance and Administration Department at internal and external meetings when required.",
      "Perform any other related duties consistent with the level and purpose of the position.",
    ],
  },
];

const KPIS = [
  "Timely preparation of annual budgets, revised estimates, cash flow forecasts and budget performance reports.",
  "Accurate and timely submission of monthly, quarterly and annual financial reports and management accounts.",
  "Effective control of payments, reconciliations, approvals, records, statutory deductions and audit requirements.",
  "Timely monitoring of cash flow, subvention requests, revenue collections and financial commitments.",
  "Availability of complete records, reconciliations and supporting schedules for internal and external audits.",
  "Reliable office support, records handling, document flow, supplies control, courier support and general administrative service delivery.",
  "Effective coordination of ICT support, system availability, data security and digital records improvements through the ICT team.",
  "Departmental staff are supervised, guided and evaluated in accordance with TURHC's performance standards and policies.",
];

const WORD_SUPERVISED_TITLES = [
  "Administrative Assistant",
  "Senior Finance Officer",
  "Senior ICT Officer",
];

function lines(values: string[]): string {
  return values.join("\n");
}

function titlesMatch(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

async function main() {
  const position = await prisma.position.findFirst({
    where: {
      title: { equals: "Manager", mode: "insensitive" },
      department: {
        name: { equals: "Finance and Administration", mode: "insensitive" },
      },
    },
    select: {
      id: true,
      title: true,
      departmentId: true,
      reportsToPositionId: true,
      headOfDepartmentPositionId: true,
      department: { select: { name: true, organizationId: true } },
      reportsToPosition: {
        select: {
          id: true,
          title: true,
          department: { select: { name: true } },
        },
      },
      directReports: {
        where: { isActive: true },
        orderBy: { title: "asc" },
        select: {
          id: true,
          title: true,
          department: { select: { name: true } },
        },
      },
      jobDescriptions: {
        orderBy: { versionNumber: "desc" },
        select: { id: true, versionNumber: true, isCurrent: true },
      },
    },
  });

  if (!position) {
    throw new Error(
      'Position "Manager" in Finance and Administration was not found.',
    );
  }

  const generalManager = await prisma.position.findFirst({
    where: {
      title: { equals: "General Manager", mode: "insensitive" },
      department: {
        organizationId: position.department.organizationId,
      },
    },
    select: {
      id: true,
      title: true,
      department: { select: { name: true } },
    },
  });

  if (!generalManager) {
    throw new Error("Position \"General Manager\" was not found.");
  }

  const namedSupervisees = await prisma.position.findMany({
    where: {
      department: {
        organizationId: position.department.organizationId,
      },
      isActive: true,
      OR: WORD_SUPERVISED_TITLES.map((title) => ({
        title: { equals: title, mode: "insensitive" as const },
      })),
    },
    select: {
      id: true,
      title: true,
      department: { select: { name: true } },
    },
  });

  const skippedSupervision = WORD_SUPERVISED_TITLES.filter(
    (title) =>
      !namedSupervisees.some((candidate) => titlesMatch(candidate.title, title)),
  );
  const attachableSupervisees = namedSupervisees.filter((candidate) => {
    if (titlesMatch(candidate.title, "Senior ICT Officer")) {
      return true;
    }

    return candidate.department.name
      .toLowerCase()
      .includes("finance");
  });
  const skippedWrongDepartment = namedSupervisees
    .filter(
      (candidate) =>
        !attachableSupervisees.some((item) => item.id === candidate.id),
    )
    .map(
      (candidate) =>
        `${candidate.title} (${candidate.department.name})`,
    );

  const supervisedPositionIds = [
    ...new Set([
      ...position.directReports.map((report) => report.id),
      ...attachableSupervisees.map((report) => report.id),
    ]),
  ];

  await prisma.position.update({
    where: { id: position.id },
    data: {
      reportsToPositionId: generalManager.id,
      headOfDepartmentPositionId: generalManager.id,
    },
  });

  for (const reportId of attachableSupervisees.map((item) => item.id)) {
    await prisma.position.update({
      where: { id: reportId },
      data: { reportsToPositionId: position.id },
    });
  }

  const refreshed = await prisma.position.findUniqueOrThrow({
    where: { id: position.id },
    select: {
      title: true,
      department: { select: { name: true } },
      reportsToPosition: {
        select: {
          title: true,
          department: { select: { name: true } },
        },
      },
      headOfDepartmentPosition: {
        select: {
          title: true,
          department: { select: { name: true } },
        },
      },
      directReports: {
        where: { isActive: true },
        orderBy: { title: "asc" },
        select: { title: true, department: { select: { name: true } } },
      },
      jobDescriptions: {
        orderBy: { versionNumber: "desc" },
        select: { id: true, versionNumber: true, isCurrent: true },
      },
    },
  });

  const reportsTo = refreshed.reportsToPosition
    ? formatReportingLineLabel(
        refreshed.reportsToPosition.title,
        refreshed.reportsToPosition.department.name,
      )
    : null;
  const headOfDepartment = refreshed.headOfDepartmentPosition
    ? formatReportingLineLabel(
        refreshed.headOfDepartmentPosition.title,
        refreshed.headOfDepartmentPosition.department.name,
      )
    : reportsTo;
  const supervision =
    refreshed.directReports.length > 0
      ? lines(refreshed.directReports.map((report) => report.title))
      : null;

  const organization = await prisma.organization.findFirst({
    select: { name: true },
    orderBy: { createdAt: "asc" },
  });
  const organizationName =
    organization?.name ?? "Tobago Urban & Rural Housing Corporation";

  const narrative = {
    title: refreshed.title,
    summary:
      "The Manager, Finance and Administration is responsible for leading the financial management, budgeting, accounting, administrative services, ICT oversight and general corporate support functions of the Tobago Urban and Rural Housing Corporation Limited (TURHC). The position ensures that the Corporation maintains sound financial planning, transparent accounting practices, strong internal controls, timely reporting, effective office administration and reliable support systems to enable TURHC to execute its affordable housing, land development, estate management and corporate sustainability mandate.\n\nThe incumbent provides strategic financial advice to the General Manager, supports the Board of Directors and Board Committees through accurate financial information, manages the Corporation's finance and administration staff, and ensures that all financial and administrative activities are conducted in accordance with approved policies, public sector governance expectations, relevant legislation, applicable accounting standards, and the Corporation's strategic objectives.",
    positionPurpose: null,
    reportsTo,
    headOfDepartment,
    subDepartment: null,
    supervisoryResponsibility: supervision,
    qualifications: lines([
      "Bachelor's Degree in Accounting, Finance, Business Administration, Management, Public Administration or a related discipline from an accredited institution.",
      "Professional accounting qualification such as ACCA, CPA, CMA or equivalent would be a strong asset.",
      "A postgraduate qualification in Finance, Business Administration, Public Sector Management or a related area would also be an asset.",
    ]),
    requiredExperience: lines([
      "At least eight (8) years' progressive experience in accounting, finance, financial management or corporate administration, including at least four (4) years in a supervisory, managerial or senior finance role.",
      "Proficiency in Microsoft Office Suite, especially Excel; accounting/financial management systems; digital records management; reporting tools; and the use of financial data for management decision-making.",
    ]),
    workingConditions: lines([
      "Work is primarily office-based at TURHC's office, with occasional attendance at meetings, project sites, stakeholder offices, banks, government offices or other locations as required.",
      "The role may require extended working hours during budget preparation, audits, Board reporting periods, major project financing activities, year-end close-off or urgent corporate matters.",
      "The incumbent will handle confidential financial, personnel, contractual and corporate information and must always maintain strict confidentiality.",
      "The role requires a high level of accuracy, professional judgement, responsiveness and accountability due to the financial and governance implications of the work.",
    ]),
    decisionMakingAuthority: lines([
      "May recommend financial policies, procedures, budgetary controls, administrative systems and internal control improvements for approval by the General Manager and/or Board of Directors.",
      "May approve or authorize departmental workflows and routine administrative actions within delegated limits and approved policies.",
      "May review, certify or recommend payments, budget submissions, financial reports, reconciliations and administrative arrangements within the Corporation's approved authority framework.",
      "May assign and monitor duties of departmental staff, approve work plans and recommend training, performance actions or staffing improvements through the approved HR process.",
      "Must escalate matters involving significant financial exposure, policy deviation, audit risk, legal risk, procurement risk, reputational risk or Board-level approval requirements to the General Manager.",
    ]),
    knowledgeSkillsAbilities: lines([
      "Sound knowledge of budgeting, management accounting, financial reporting, cash flow management, internal controls, audit processes, statutory deductions, payroll support, public sector financial procedures, corporate administration and governance requirements.",
      "Advanced understanding of state enterprises, performance monitoring frameworks, public sector procurement regulations and relevant statutory compliance legislation.",
      "Strong knowledge of International Financial Reporting Standards (IFRS) for local compliance and reporting.",
      "Advanced knowledge of corporate financial planning, cash flow management, expenditure control and financial risk mitigation strategies.",
      "Ability to analyze complex financial data into simple terminology to provide advice to the General Manager and Board of Directors.",
      "Excellent written, verbal and presentation skills to effectively collaborate with internal and external regulatory entities.",
      "Ability to maintain confidentiality, ethics, transparency and public accountability standards.",
      "Ability to work cohesively with multi-disciplinary teams to achieve organizational objectives.",
    ]),
    confidentiality:
      "The incumbent will handle confidential financial, personnel, contractual and corporate information and must always maintain the highest standards of confidentiality, integrity, professionalism and public accountability.",
    revisionsNote: `Management reserves the right to amend this job description as required based on the changing needs of ${organizationName}.`,
  };

  const criteria = [
    ...DUTY_GROUPS.map((group, index) => ({
      criterionType: JobCriterionType.DUTY,
      title: group.title,
      description: lines(group.items),
      measurement: null,
      weight: 0,
      sortOrder: index + 1,
      isActive: true,
    })),
    ...KPIS.map((title, index) => ({
      criterionType: JobCriterionType.KEY_PERFORMANCE_INDICATOR,
      title,
      description: null,
      measurement: null,
      weight: 0,
      sortOrder: DUTY_GROUPS.length + index + 1,
      isActive: true,
    })),
  ];

  const current = refreshed.jobDescriptions.find((item) => item.isCurrent);
  const latestVersion = refreshed.jobDescriptions[0]?.versionNumber ?? 0;

  await prisma.$transaction(async (transaction) => {
    if (current) {
      await transaction.jobDescriptionCriterion.deleteMany({
        where: { jobDescriptionId: current.id },
      });

      await transaction.positionJobDescription.update({
        where: { id: current.id },
        data: {
          ...narrative,
          status: JobDescriptionStatus.ACTIVE,
          isCurrent: true,
          effectiveFrom: new Date(),
          effectiveUntil: null,
          criteria: { create: criteria },
        },
      });
      return;
    }

    if (latestVersion > 0) {
      await transaction.positionJobDescription.updateMany({
        where: { positionId: position.id, isCurrent: true },
        data: {
          isCurrent: false,
          status: JobDescriptionStatus.RETIRED,
        },
      });
    }

    await transaction.positionJobDescription.create({
      data: {
        positionId: position.id,
        versionNumber: latestVersion + 1,
        ...narrative,
        status: JobDescriptionStatus.ACTIVE,
        isCurrent: true,
        effectiveFrom: new Date(),
        effectiveUntil: null,
        criteria: { create: criteria },
      },
    });
  });

  console.log(
    JSON.stringify(
      {
        position: refreshed.title,
        department: refreshed.department.name,
        reportsTo,
        headOfDepartment,
        supervision: refreshed.directReports.map(
          (report) => `${report.title} (${report.department.name})`,
        ),
        skippedSupervision,
        skippedWrongDepartment,
        supervisedPositionIds,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
