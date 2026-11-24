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
    title: "ICT Planning, Policy and Governance",
    items: [
      "Assist the Manager, Finance and Administration in developing and implementing ICT plans, policies, standards and procedures aligned with TURHC’s operational and strategic needs.",
      "Assess ICT requirements across departments and recommend practical technology solutions that improve service delivery, accountability, productivity and information management.",
      "Develop and maintain ICT work plans, maintenance schedules, user support procedures, equipment replacement plans and ICT risk registers.",
      "Support the development of ICT governance arrangements for software use, user access, data storage, cybersecurity, records management, equipment control and acceptable use of technology.",
      "Prepare ICT reports, briefing notes, cost estimates, technical specifications and status updates for management consideration.",
    ],
  },
  {
    title: "Systems, Network and Infrastructure Administration",
    items: [
      "Oversee the operation, maintenance and support of TURHC’s computer systems, servers, workstations, printers, scanners, network devices, internet connectivity, telephony and related ICT infrastructure.",
      "Manage user accounts, permissions, passwords, shared drives, email accounts, cloud platforms and access rights in accordance with approved authorization procedures.",
      "Monitor system performance, connectivity, storage, backups, licences and equipment condition to ensure reliable operations.",
      "Coordinate timely troubleshooting of hardware, software, connectivity and systems issues, ensuring that disruptions are recorded, prioritized and resolved within reasonable timeframes.",
      "Liaise with vendors and service providers to support installation, configuration, warranty claims, repairs, upgrades and service continuity.",
    ],
  },
  {
    title: "Cybersecurity, Data Protection and Business Continuity",
    items: [
      "Implement and monitor practical cybersecurity controls, including antivirus protection, patching, secure passwords, access controls, backup routines, safe email practices and incident reporting procedures.",
      "Support the protection of confidential corporate, employee, financial, procurement, legal, customer and project information from unauthorized access, loss, misuse or disclosure.",
      "Maintain backup schedules and support restoration testing to ensure that critical records and systems can be recovered in the event of system failure, cyber incident or disaster.",
      "Advise staff on safe ICT practices, phishing awareness, proper handling of sensitive data and responsible use of TURHC ICT equipment and systems.",
      "Escalate cybersecurity risks, suspected breaches, data loss events or serious system vulnerabilities to the Manager, Finance and Administration for immediate action.",
    ],
  },
  {
    title: "ICT Asset, Licence and Vendor Management",
    items: [
      "Maintain an up-to-date ICT asset register covering computers, laptops, tablets, printers, scanners, networking equipment, phones, software licences and related accessories.",
      "Track equipment assignments, transfers, repairs, disposals, warranty periods, licence renewals and replacement needs.",
      "Prepare technical specifications and support procurement processes for ICT hardware, software, licences, network services, maintenance services and related support contracts.",
      "Confirm receipt, configuration and deployment of ICT equipment and ensure that new assets are properly tagged, recorded and assigned.",
      "Monitor vendor performance and assist in verifying that contracted ICT services are delivered in accordance with agreed requirements.",
    ],
  },
  {
    title: "User Support, Training and Service Desk Coordination",
    items: [
      "Provide and coordinate technical support to staff for hardware, software, email, printing, file access, internet, telephony, video conferencing and other ICT-related needs.",
      "Supervise assigned ICT support staff in responding to user requests, resolving technical issues, maintaining equipment and documenting support actions.",
      "Maintain a helpdesk or issue log showing user requests, actions taken, response times, recurring problems and outstanding matters.",
      "Prepare simple user guides, ICT notices and training sessions to improve staff confidence in the use of approved systems and digital tools.",
      "Promote a helpful, responsive and professional ICT support culture across the Corporation.",
    ],
  },
  {
    title: "Digital Records and Systems Support",
    items: [
      "Support departments in maintaining organized electronic files, shared folders, access permissions and digital records structures that promote easy retrieval and proper confidentiality.",
      "Assist with the implementation and administration of systems for finance, human resources, procurement, project management, document management, customer records, email and office productivity.",
      "Work with departments to improve manual processes through practical digital workflows, templates, registers, dashboards or approved software solutions.",
      "Support data quality by assisting users with proper naming conventions, version control, document storage, file security and controlled access to sensitive information.",
      "Provide technical support for meetings, presentations, Board-related documentation and corporate reporting where ICT assistance is required.",
    ],
  },
  {
    title: "Supervision and Unit Administration",
    items: [
      "Assign, guide and review the work of staff under supervision to ensure timely delivery of ICT support and proper maintenance of ICT records.",
      "Provide coaching, on-the-job training and performance feedback to staff under supervision.",
      "Ensure ICT files, support logs, asset records, licences, contracts, service reports and other records are complete, current and properly filed.",
      "Prepare periodic reports on ICT performance, equipment status, outstanding issues, cybersecurity matters, vendor support and recommended improvements.",
      "Perform any other related duties assigned by the Manager, Finance and Administration or authorized officer.",
    ],
  },
];

const KPIS = [
  "ICT systems, internet, email, printing and shared resources maintained with minimal avoidable downtime.",
  "User support requests logged, prioritized and resolved within agreed timelines.",
  "ICT asset register, software license records and equipment assignment records kept accurate and current.",
  "Backups, access controls, cybersecurity updates and basic ICT risk controls implemented and monitored.",
  "Timely ICT reports, technical advice, specifications and cost estimates prepared for management decision-making.",
  "Assigned ICT support staff properly guided, supervised and held accountable for assigned tasks.",
  "Confidentiality, data protection and information security practices maintained across ICT operations.",
];

function lines(values: string[]): string {
  return values.join("\n");
}

async function main() {
  const position = await prisma.position.findFirst({
    where: {
      title: { equals: "Senior ICT Officer", mode: "insensitive" },
    },
    select: {
      id: true,
      title: true,
      department: { select: { name: true } },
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
        select: { title: true },
      },
      jobDescriptions: {
        orderBy: { versionNumber: "desc" },
        select: { id: true, versionNumber: true, isCurrent: true },
      },
    },
  });

  if (!position) {
    throw new Error('Position "Senior ICT Officer" was not found.');
  }

  if (!position.reportsToPosition) {
    throw new Error(
      'Senior ICT Officer has no reporting line. Set Reports to before loading the job description.',
    );
  }

  const reportsTo = formatReportingLineLabel(
    position.reportsToPosition.title,
    position.reportsToPosition.department.name,
  );
  const supervision =
    position.directReports.length > 0
      ? lines(position.directReports.map((report) => report.title))
      : null;
  const organization = await prisma.organization.findFirst({
    select: { name: true },
    orderBy: { createdAt: "asc" },
  });
  const organizationName =
    organization?.name ?? "Tobago Urban & Rural Housing Corporation";

  const narrative = {
    title: position.title,
    summary:
      "The Senior ICT Officer is responsible for leading and coordinating the day-to-day ICT function of TURHC, including network administration, systems support, cybersecurity controls, ICT asset management, digital records support, user support, data protection practices and technology improvements required to support the Corporation’s housing, estate management, finance, procurement, legal, human resource and project operations.\n\nThe incumbent provides technical leadership to assigned ICT support staff, advises the Manager, Finance and Administration on ICT needs and risks, and ensures that TURHC’s ICT systems are reliable, secure, properly documented and responsive to the needs of a growing special-purpose housing corporation. The position is expected to support digital transformation, improve internal workflows and maintain practical ICT controls suitable for a public-sector operating environment.",
    positionPurpose: null,
    reportsTo,
    headOfDepartment: reportsTo,
    subDepartment: null,
    supervisoryResponsibility: supervision,
    qualifications: lines([
      "A Bachelor’s Degree in Information Technology, Computer Science, Information Systems, Computer Engineering, Network Administration, Cybersecurity, Business Information Systems or a related discipline from a recognized institution.",
      "A recognized Diploma or Associate Degree in Information Technology or a related field, together with substantial relevant experience and professional ICT certifications, may also be accepted.",
      "Professional certification such as CompTIA A+, Network+, Security+, Microsoft 365/Azure, Cisco CCNA, ITIL Foundation, cybersecurity, cloud administration or other relevant ICT certification would be an asset.",
    ]),
    requiredExperience: lines([
      "At least five (5) years’ progressive experience in ICT support, systems administration, network administration, cybersecurity support, ICT service delivery or related ICT operations, including at least two (2) years in a senior, supervisory or technical lead role.",
      "Working knowledge of network administration, Microsoft 365 or similar productivity platforms, user support, cybersecurity basics, data backup, ICT asset management, hardware/software troubleshooting and public sector information management requirements.",
    ]),
    workingConditions: lines([
      "Office-based role with regular movement throughout TURHC’s offices to support users, equipment and meetings.",
      "May be required to work outside normal hours to support urgent ICT issues, system maintenance, meetings, deadlines or service interruptions.",
    ]),
    decisionMakingAuthority: lines([
      "Prioritizes routine ICT support requests and assigns work to ICT staff under supervision.",
      "Recommends ICT purchases, upgrades, repairs, renewals and replacement of equipment for management approval.",
      "Implements approved ICT procedures, access controls, maintenance schedules and support arrangements.",
      "Escalates high-risk, high-cost, cybersecurity, policy or service interruption matters to the Manager, Finance and Administration.",
      "Does not commit TURHC to expenditure, contracts, policies or major system changes without required approvals.",
    ]),
    knowledgeSkillsAbilities: lines([
      "Strong ability to troubleshoot hardware, software, network, email, printing and systems issues.",
      "Practical understanding of cybersecurity risks, access controls, backups, phishing threats and safe data handling.",
      "Ability to manage ICT tasks, support logs, maintenance schedules, inventories and competing priorities.",
      "Ability to guide ICT staff, assign work, monitor performance and build a service-focused team culture.",
      "Ability to explain technical issues clearly to non-technical staff and prepare concise reports and instructions.",
      "Ability to handle sensitive corporate, employee, financial, customer and legal information with discretion.",
      "Ability to diagnose issues, identify practical solutions and escalate risks appropriately.",
      "Commitment to responsive, respectful and solution-oriented support to all departments.",
    ]),
    confidentiality:
      "The incumbent is required to maintain the highest standards of confidentiality, integrity, professionalism and impartiality in the handling of TURHC’s ICT systems, digital records, passwords, access rights, employee information, customer data, financial records, procurement information, legal documents and other sensitive corporate information. The incumbent must comply with approved policies, lawful instructions, information security requirements and public sector standards of accountability and ethical conduct.",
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

  const current = position.jobDescriptions.find((item) => item.isCurrent);
  const latestVersion = position.jobDescriptions[0]?.versionNumber ?? 0;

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
        position: position.title,
        department: position.department.name,
        reportsTo,
        supervision: position.directReports.map((report) => report.title),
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
