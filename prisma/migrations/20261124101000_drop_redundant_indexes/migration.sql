-- DropIndex
DROP INDEX "audit"."audit_events_entityType_entityId_idx";

-- DropIndex
DROP INDEX "audit"."audit_events_moduleKey_idx";

-- DropIndex
DROP INDEX "audit"."audit_events_organizationId_idx";

-- DropIndex
DROP INDEX "core"."roles_organizationId_idx";

-- DropIndex
DROP INDEX "core"."users_employeeId_idx";

-- DropIndex
DROP INDEX "core"."users_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."departments_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."employee_assignments_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."employee_correspondences_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."employee_correspondences_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."employee_credentials_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."employee_file_checklist_items_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."employee_leave_balances_contractId_leaveTypeId_idx";

-- DropIndex
DROP INDEX "hr"."employee_leave_balances_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."employee_training_records_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."employees_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."employment_contracts_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."leave_approval_steps_approverUserId_idx";

-- DropIndex
DROP INDEX "hr"."leave_requests_organizationId_idx";

-- DropIndex
DROP INDEX "hr"."organization_holidays_organizationId_holidayDate_idx";

-- DropIndex
DROP INDEX "hr"."performance_appraisals_employeeId_idx";

-- DropIndex
DROP INDEX "hr"."position_job_descriptions_positionId_idx";

-- DropIndex
DROP INDEX "hr"."positions_departmentId_idx";

-- DropIndex
DROP INDEX "hr"."stored_files_organizationId_idx";

