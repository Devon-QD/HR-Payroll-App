"use client";

import {
  restoreChecklistDirectAttachmentVersion,
  restoreEmployeeCredentialAttachmentVersion,
  restoreEmployeeQualificationAttachmentVersion,
  restoreEmployeeTrainingAttachmentVersion,
} from "@/src/modules/hr/actions/manage-employee-file-attachment-versions";
import { StoredFileVersionHistory } from "@/src/modules/hr/components/stored-file-version-history";
import type { StoredFileVersionEntry } from "@/src/modules/hr/lib/stored-file-version-chain";

type CommonProps = {
  employeeId: string;
  versions: StoredFileVersionEntry[];
  canManage: boolean;
  variant?: "section" | "inline";
};

export function CredentialAttachmentVersionHistory({
  employeeId,
  credentialId,
  versions,
  canManage,
  variant = "inline",
}: CommonProps & { credentialId: string }) {
  return (
    <StoredFileVersionHistory
      variant={variant}
      versions={versions}
      canManage={canManage}
      downloadHrefFor={(versionId) =>
        `/people/employees/${employeeId}/credentials/${credentialId}/attachment/versions/${versionId}`
      }
      restoreAction={restoreEmployeeCredentialAttachmentVersion}
      restoreHiddenFields={
        <>
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="credentialId" value={credentialId} />
        </>
      }
      title="Attachment versions"
    />
  );
}

export function TrainingAttachmentVersionHistory({
  employeeId,
  trainingId,
  versions,
  canManage,
  variant = "inline",
}: CommonProps & { trainingId: string }) {
  return (
    <StoredFileVersionHistory
      variant={variant}
      versions={versions}
      canManage={canManage}
      downloadHrefFor={(versionId) =>
        `/people/employees/${employeeId}/training/${trainingId}/attachment/versions/${versionId}`
      }
      restoreAction={restoreEmployeeTrainingAttachmentVersion}
      restoreHiddenFields={
        <>
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="trainingId" value={trainingId} />
        </>
      }
      title="Attachment versions"
    />
  );
}

export function QualificationAttachmentVersionHistory({
  employeeId,
  documentId,
  versions,
  canManage,
  variant = "inline",
}: CommonProps & { documentId: string }) {
  return (
    <StoredFileVersionHistory
      variant={variant}
      versions={versions}
      canManage={canManage}
      downloadHrefFor={(versionId) =>
        `/people/employees/${employeeId}/qualifications/${documentId}/file/versions/${versionId}`
      }
      restoreAction={restoreEmployeeQualificationAttachmentVersion}
      restoreHiddenFields={
        <>
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="documentId" value={documentId} />
        </>
      }
      title="Attachment versions"
    />
  );
}

export function ChecklistDirectAttachmentVersionHistory({
  employeeId,
  checklistItemId,
  itemType,
  versions,
  canManage,
  variant = "inline",
}: CommonProps & { checklistItemId: string; itemType: string }) {
  return (
    <StoredFileVersionHistory
      variant={variant}
      versions={versions}
      canManage={canManage}
      downloadHrefFor={(versionId) =>
        `/people/employees/${employeeId}/documents/checklist/${itemType}/file/versions/${versionId}`
      }
      restoreAction={restoreChecklistDirectAttachmentVersion}
      restoreHiddenFields={
        <>
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="checklistItemId" value={checklistItemId} />
        </>
      }
      title="Attachment versions"
    />
  );
}
