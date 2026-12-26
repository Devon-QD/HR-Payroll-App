import { describe, expect, it } from "vitest";

import {
  EMPLOYEE_FILE_ATTENTION_PREVIEW_LIMIT,
  buildEmployeeFileAttention,
} from "@/src/modules/hr/lib/employee-file-attention";
import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type { EmployeeFileChecklistView } from "@/src/modules/hr/data/get-employee-file-checklist";
import type {
  CredentialListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import type { EmployeeFileUpdateRequestItem } from "@/src/modules/hr/data/get-employee-file-update-requests";

function letter(
  overrides: Partial<CorrespondenceListItem> & Pick<CorrespondenceListItem, "id" | "title">,
): CorrespondenceListItem {
  return {
    category: "GENERAL",
    subType: null,
    status: "ISSUED",
    employeeVisible: true,
    managerVisible: false,
    requiresAcknowledgement: true,
    allowsEmployeeResponse: false,
    effectiveDate: "2026-01-01",
    issueDate: "2026-01-01",
    retentionUntil: null,
    attachmentCount: 0,
    issuedByName: null,
    canAcknowledge: false,
    isAckOverdue: false,
    ...overrides,
  };
}

describe("buildEmployeeFileAttention", () => {
  it("returns quiet summary when nothing needs review", () => {
    const summary = buildEmployeeFileAttention({
      employeeId: "e1",
      checklist: {
        employeeId: "e1",
        items: [],
        pack: null,
        packSlots: [],
        completeCount: 5,
        totalCount: 5,
        totalApplicableCount: 5,
        percentComplete: 100,
        isComplete: true,
        missingLabels: [],
        completeness: {
          completeCount: 5,
          totalCount: 5,
          percentComplete: 100,
          isComplete: true,
          missingItemTypes: [],
          missingLabels: [],
        },
        requiredLabel: "Required (5/5)",
      } satisfies EmployeeFileChecklistView,
      updateRequests: [],
      letters: [],
      credentials: [],
      trainingRecords: [],
      includeUpdateRequests: true,
    });

    expect(summary.isQuiet).toBe(true);
    expect(summary.items).toEqual([]);
    expect(summary.stripParts).toEqual([]);
  });

  it("collects open requests, missing pack items, overdue acks, and expiry", () => {
    const checklist = {
      employeeId: "e1",
      items: [
        {
          itemType: "COPY_OF_ID",
          label: "Copy of your ID",
          status: "MISSING",
          required: true,
          allowsNotApplicable: false,
          notApplicable: false,
          notes: null,
          employeeVisible: true,
          sourceKind: null,
          linkedLabel: null,
          qualificationDocumentId: null,
          credentialId: null,
          correspondenceId: null,
          hasDirectAttachment: false,
          assumptionOfDutySignedAt: null,
          downloadHref: null,
          details: null,
          fileName: null,
          linkedHref: null,
          checklistItemId: null,
          storedFileId: null,
          versions: [],
        },
      ],
      pack: null,
      packSlots: [],
      completeCount: 4,
      totalCount: 5,
      totalApplicableCount: 5,
      percentComplete: 80,
      isComplete: false,
      missingLabels: ["Copy of your ID"],
      completeness: {
        completeCount: 4,
        totalCount: 5,
        percentComplete: 80,
        isComplete: false,
        missingItemTypes: ["COPY_OF_ID"],
        missingLabels: ["Copy of your ID"],
      },
      requiredLabel: "Required (4/5)",
    } satisfies EmployeeFileChecklistView;

    const requests: EmployeeFileUpdateRequestItem[] = [
      {
        id: "r1",
        title: "New passport scan",
        note: null,
        status: "OPEN",
        requestType: "COPY_OF_ID",
        createdAt: "2026-11-01T00:00:00.000Z",
        resolvedAt: null,
        requestedByName: "Alex Admin",
        requestedByUserId: "u1",
        resolvedByName: null,
        fileName: null,
        hasAttachment: false,
        downloadHref: null,
      },
    ];

    const credentials = [
      {
        id: "c1",
        name: "Driver licence",
        issuer: null,
        referenceNumber: null,
        addedByUserId: null,
        issueDate: null,
        expiryDate: "2026-12-01",
        employeeVisible: true,
        expiryStatus: "EXPIRING",
        standing: null,
        hasAttachment: true,
        downloadHref: null,
        mimeType: null,
        storedFileId: null,
        versions: [],
      } satisfies CredentialListItem,
    ];

    const training = [
      {
        id: "t1",
        courseName: "First aid",
        provider: null,
        completedAt: "2024-01-01",
        expiryDate: "2025-01-01",
        employeeVisible: true,
        expiryStatus: "EXPIRED",
        standing: null,
        hasAttachment: true,
        downloadHref: null,
        mimeType: null,
        storedFileId: null,
        versions: [],
      } satisfies TrainingListItem,
    ];

    const summary = buildEmployeeFileAttention({
      employeeId: "e1",
      checklist,
      updateRequests: requests,
      letters: [
        letter({
          id: "l1",
          title: "Policy update",
          isAckOverdue: true,
          canAcknowledge: true,
        }),
      ],
      credentials,
      trainingRecords: training,
      includeUpdateRequests: true,
    });

    expect(summary.isQuiet).toBe(false);
    expect(summary.openRequestCount).toBe(1);
    expect(summary.missingCount).toBe(1);
    expect(summary.overdueAckCount).toBe(1);
    expect(summary.expiringCount).toBe(2);
    expect(summary.stripParts).toEqual([
      "1 upload to review",
      "1 required missing",
      "1 overdue ack",
      "2 expiring",
    ]);
    expect(summary.items.map((item) => item.key)).toEqual([
      "request-r1",
      "missing-COPY_OF_ID",
      "ack-l1",
      "expiring-c1",
      "expiring-t1",
    ]);
  });

  it("omits update requests when includeUpdateRequests is false", () => {
    const summary = buildEmployeeFileAttention({
      employeeId: "e1",
      checklist: null,
      updateRequests: [
        {
          id: "r1",
          title: "Hidden from manager",
          note: null,
          status: "OPEN",
          requestType: "OTHER",
          createdAt: "2026-11-01T00:00:00.000Z",
          resolvedAt: null,
          requestedByName: null,
          requestedByUserId: "u1",
          resolvedByName: null,
          fileName: null,
          hasAttachment: false,
          downloadHref: null,
        },
      ],
      letters: [],
      credentials: [],
      trainingRecords: [],
      includeUpdateRequests: false,
    });

    expect(summary.items).toEqual([]);
    expect(summary.openRequestCount).toBe(0);
  });

  it("ignores optional pack slots when counting required missing", () => {
    const summary = buildEmployeeFileAttention({
      employeeId: "e1",
      checklist: {
        employeeId: "e1",
        items: [
          {
            itemType: "MARRIAGE_CERTIFICATE",
            label: "Marriage certificate",
            status: "MISSING",
            required: false,
            allowsNotApplicable: true,
            notApplicable: false,
            notes: null,
            employeeVisible: true,
            sourceKind: null,
            linkedLabel: null,
            qualificationDocumentId: null,
            credentialId: null,
            correspondenceId: null,
            hasDirectAttachment: false,
            assumptionOfDutySignedAt: null,
            downloadHref: null,
            details: null,
            fileName: null,
            linkedHref: null,
            checklistItemId: null,
            storedFileId: null,
            versions: [],
          },
        ],
        pack: { id: "p1", code: "DEFAULT", name: "Standard" },
        packSlots: [],
        completeCount: 4,
        totalCount: 4,
        totalApplicableCount: 4,
        percentComplete: 100,
        isComplete: true,
        missingLabels: [],
        completeness: {
          completeCount: 4,
          totalCount: 4,
          percentComplete: 100,
          isComplete: true,
          missingItemTypes: [],
          missingLabels: [],
        },
        requiredLabel: "Required (4/4)",
      } satisfies EmployeeFileChecklistView,
      updateRequests: [],
      letters: [],
      credentials: [],
      trainingRecords: [],
    });

    expect(summary.missingCount).toBe(0);
    expect(summary.isQuiet).toBe(true);
  });

  it("exposes a preview cap for flat lists", () => {
    expect(EMPLOYEE_FILE_ATTENTION_PREVIEW_LIMIT).toBe(5);
  });
});
