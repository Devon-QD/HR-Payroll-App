# StoredFile versioning

**Status:** Schema + create helper + contract document version UI (0.4.1) + employee file pack attachment versioning (Direction C). MFA deferred — custom session auth has no TOTP stack yet (`docs/authz-matrix.md`).

## Model

`StoredFile.replacesFileId` → prior version. New uploads create a new row; callers that keep a “current” pointer (checklist, contract PDF, credentials, training, qualifications) should store the new id and pass `replacesFileId` when replacing.

Current pointers:

| Surface | Pointer column |
| --- | --- |
| Employment contract filed PDF | `EmploymentContract.storedFileId` |
| Credential / licence attachment | `EmployeeCredential.storedFileId` |
| Training attachment | `EmployeeTrainingRecord.storedFileId` |
| Qualification proof | `EmployeeQualificationDocument.storedFileId` |
| Checklist direct attachment (e.g. assumption of duty) | `EmployeeFileChecklistItem.storedFileId` |
| ESS file-update request | `EmployeeFileUpdateRequest.storedFileId` |

Denormalized `storageKey` / `fileName` / `mimeType` / `fileSize` stay in sync with the **current** pointer for download routes that have not moved fully onto StoredFile yet.

## Helper

`createStoredFileRecord({ …, replacesFileId })` in `src/modules/hr/lib/create-stored-file-record.ts`.

`storeVersionedEmployeeFileAttachment` in `src/modules/hr/lib/store-versioned-employee-file-attachment.ts` stores the binary, optionally backfills a legacy denormalized attachment into a StoredFile row, then creates the new version with `replacesFileId`. **Prior binaries are not deleted.**

`getStoredFileVersionChain(currentFileId)` walks `replacesFileId` to the root, then fans out via `replacedBy` so restores that re-point the current id still show the full family.

`resolveRestorableStoredFileVersion` validates chain membership + non-archived binaries before pointer restore.

## Shipped surfaces

- **Employment contract filed PDF** (`uploadEmploymentContractDocument`): passes `replacesFileId`, keeps prior StoredFile rows (no dispose of versioned binaries). Contract detail shows **Document versions** with download + restore (pointer switch; audit `UPDATE`).
- Download a prior contract version: `/people/employees/[id]/contracts/[contractId]/document/versions/[storedFileId]` (must be in the contract’s version family; archived rows 404).
- **Checklist / credential / training / qualification uploads**: create a new StoredFile linked to the prior pointer; freeze (`Employee.fileFrozenAt`) blocks upload + restore; archived / legal-hold binaries are not restorable when `archivedAt` is set. Inline **Attachment versions** under document rows / checklist slots (shared `EmployeeFileDocumentRow.versionHistory` + `StoredFileVersionHistory` variant=`inline`).
- Prior employee-file version downloads:
  - `/people/employees/[id]/credentials/[credentialId]/attachment/versions/[storedFileId]`
  - `/people/employees/[id]/training/[trainingId]/attachment/versions/[storedFileId]`
  - `/people/employees/[id]/qualifications/[documentId]/file/versions/[storedFileId]`
  - `/people/employees/[id]/documents/checklist/[itemType]/file/versions/[storedFileId]`

## Migration

`prisma/migrations/20261127210000_employee_file_attachment_versioning` adds nullable `storedFileId` FKs on credentials, training records, qualification documents, and checklist items.

## Not yet

- Employee file update requests create a StoredFile but do not link `replacesFileId` into checklist items when HR applies the request.
- Automatic archive of superseded binaries (retention jobs remain separate).
- ESS self-service does not show version history / restore (HR-only).
