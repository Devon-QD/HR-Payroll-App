-- CreateIndex
CREATE INDEX IF NOT EXISTS "asset_assignments_assignedByUserId_idx" ON "assets"."asset_assignments"("assignedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "asset_documents_assetId_idx" ON "assets"."asset_documents"("assetId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "asset_documents_uploadedByUserId_idx" ON "assets"."asset_documents"("uploadedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "leave_request_acknowledgements_acknowledgerEmployeeId_idx" ON "hr"."leave_request_acknowledgements"("acknowledgerEmployeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ach_payment_batch_details_payrollPaymentAllocationId_idx" ON "payroll"."ach_payment_batch_details"("payrollPaymentAllocationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_gratuity_settlements_employeeId_idx" ON "payroll"."employee_gratuity_settlements"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_gratuity_settlements_policyId_idx" ON "payroll"."employee_gratuity_settlements"("policyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_gratuity_settlements_approvedByUserId_idx" ON "payroll"."employee_gratuity_settlements"("approvedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_gratuity_settlements_voidedByUserId_idx" ON "payroll"."employee_gratuity_settlements"("voidedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_gratuity_settlements_taxRemittedByUserId_idx" ON "payroll"."employee_gratuity_settlements"("taxRemittedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_payroll_recurring_items_createdById_idx" ON "payroll"."employee_payroll_recurring_items"("createdById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "gratuity_accrual_entries_postedByUserId_idx" ON "payroll"."gratuity_accrual_entries"("postedByUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payroll_payment_allocations_sourceAllocationId_idx" ON "payroll"."payroll_payment_allocations"("sourceAllocationId");
