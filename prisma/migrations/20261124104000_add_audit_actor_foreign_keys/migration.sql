-- CreateIndex
CREATE INDEX "ach_payment_batches_replacementBatchId_idx" ON "payroll"."ach_payment_batches"("replacementBatchId");

-- CreateIndex
CREATE INDEX "ach_payment_batches_preparedByUserId_idx" ON "payroll"."ach_payment_batches"("preparedByUserId");

-- CreateIndex
CREATE INDEX "ach_payment_batches_approvedByUserId_idx" ON "payroll"."ach_payment_batches"("approvedByUserId");

-- CreateIndex
CREATE INDEX "ach_payment_batches_releasedByUserId_idx" ON "payroll"."ach_payment_batches"("releasedByUserId");

-- CreateIndex
CREATE INDEX "ach_payment_batches_reconciledByUserId_idx" ON "payroll"."ach_payment_batches"("reconciledByUserId");

-- CreateIndex
CREATE INDEX "ach_payment_batches_supersedesBatchId_idx" ON "payroll"."ach_payment_batches"("supersedesBatchId");

-- CreateIndex
CREATE INDEX "employee_annual_payroll_projections_generatedByUserId_idx" ON "payroll"."employee_annual_payroll_projections"("generatedByUserId");

-- CreateIndex
CREATE INDEX "employee_annual_payroll_projections_approvedByUserId_idx" ON "payroll"."employee_annual_payroll_projections"("approvedByUserId");

-- CreateIndex
CREATE INDEX "employee_bank_accounts_verifiedByUserId_idx" ON "payroll"."employee_bank_accounts"("verifiedByUserId");

-- CreateIndex
CREATE INDEX "employee_bank_accounts_supersedesAccountId_idx" ON "payroll"."employee_bank_accounts"("supersedesAccountId");

-- CreateIndex
CREATE INDEX "employee_bank_accounts_createdByUserId_idx" ON "payroll"."employee_bank_accounts"("createdByUserId");

-- CreateIndex
CREATE INDEX "employee_earning_treatment_overrides_enteredByUserId_idx" ON "payroll"."employee_earning_treatment_overrides"("enteredByUserId");

-- CreateIndex
CREATE INDEX "employee_earning_treatment_overrides_approvedByUserId_idx" ON "payroll"."employee_earning_treatment_overrides"("approvedByUserId");

-- CreateIndex
CREATE INDEX "employee_opening_ytd_balances_verifiedByUserId_idx" ON "payroll"."employee_opening_ytd_balances"("verifiedByUserId");

-- CreateIndex
CREATE INDEX "employee_opening_ytd_balances_createdByUserId_idx" ON "payroll"."employee_opening_ytd_balances"("createdByUserId");

-- CreateIndex
CREATE INDEX "employee_opening_ytd_balances_updatedByUserId_idx" ON "payroll"."employee_opening_ytd_balances"("updatedByUserId");

-- CreateIndex
CREATE INDEX "employee_payroll_allocations_createdByUserId_idx" ON "payroll"."employee_payroll_allocations"("createdByUserId");

-- CreateIndex
CREATE INDEX "employee_payroll_statutory_overrides_requestedByUserId_idx" ON "payroll"."employee_payroll_statutory_overrides"("requestedByUserId");

-- CreateIndex
CREATE INDEX "employee_payroll_statutory_overrides_approvedByUserId_idx" ON "payroll"."employee_payroll_statutory_overrides"("approvedByUserId");

-- CreateIndex
CREATE INDEX "employee_prior_employment_documents_uploadedByUserId_idx" ON "payroll"."employee_prior_employment_documents"("uploadedByUserId");

-- CreateIndex
CREATE INDEX "employee_prior_employment_ytds_verifiedByUserId_idx" ON "payroll"."employee_prior_employment_ytds"("verifiedByUserId");

-- CreateIndex
CREATE INDEX "employee_prior_employment_ytds_createdByUserId_idx" ON "payroll"."employee_prior_employment_ytds"("createdByUserId");

-- CreateIndex
CREATE INDEX "employee_prior_employment_ytds_updatedByUserId_idx" ON "payroll"."employee_prior_employment_ytds"("updatedByUserId");

-- CreateIndex
CREATE INDEX "employee_tax_profiles_createdByUserId_idx" ON "payroll"."employee_tax_profiles"("createdByUserId");

-- CreateIndex
CREATE INDEX "employee_tax_profiles_updatedByUserId_idx" ON "payroll"."employee_tax_profiles"("updatedByUserId");

-- CreateIndex
CREATE INDEX "employee_tax_year_adjustments_enteredByUserId_idx" ON "payroll"."employee_tax_year_adjustments"("enteredByUserId");

-- CreateIndex
CREATE INDEX "employee_tax_year_adjustments_approvedByUserId_idx" ON "payroll"."employee_tax_year_adjustments"("approvedByUserId");

-- CreateIndex
CREATE INDEX "nis_class_z_rates_createdByUserId_idx" ON "payroll"."nis_class_z_rates"("createdByUserId");

-- CreateIndex
CREATE INDEX "nis_class_z_rates_updatedByUserId_idx" ON "payroll"."nis_class_z_rates"("updatedByUserId");

-- CreateIndex
CREATE INDEX "pay_runs_postedById_idx" ON "payroll"."pay_runs"("postedById");

-- CreateIndex
CREATE INDEX "pay_runs_createdById_idx" ON "payroll"."pay_runs"("createdById");

-- CreateIndex
CREATE INDEX "paye_tax_configs_approvedByUserId_idx" ON "payroll"."paye_tax_configs"("approvedByUserId");

-- CreateIndex
CREATE INDEX "payroll_line_items_createdById_idx" ON "payroll"."payroll_line_items"("createdById");

-- CreateIndex
CREATE INDEX "payroll_payment_allocations_resolvedByUserId_idx" ON "payroll"."payroll_payment_allocations"("resolvedByUserId");

-- CreateIndex
CREATE INDEX "payroll_payments_generatedByUserId_idx" ON "payroll"."payroll_payments"("generatedByUserId");

-- CreateIndex
CREATE INDEX "payroll_payments_approvedByUserId_idx" ON "payroll"."payroll_payments"("approvedByUserId");

-- CreateIndex
CREATE INDEX "payroll_periods_createdById_idx" ON "payroll"."payroll_periods"("createdById");

-- CreateIndex
CREATE INDEX "payslips_excludedByUserId_idx" ON "payroll"."payslips"("excludedByUserId");

-- CreateIndex
CREATE INDEX "payslips_releasedById_idx" ON "payroll"."payslips"("releasedById");

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_profiles" ADD CONSTRAINT "employee_tax_profiles_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_profiles" ADD CONSTRAINT "employee_tax_profiles_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_ytds" ADD CONSTRAINT "employee_prior_employment_ytds_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_ytds" ADD CONSTRAINT "employee_prior_employment_ytds_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_ytds" ADD CONSTRAINT "employee_prior_employment_ytds_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_opening_ytd_balances" ADD CONSTRAINT "employee_opening_ytd_balances_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_opening_ytd_balances" ADD CONSTRAINT "employee_opening_ytd_balances_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_opening_ytd_balances" ADD CONSTRAINT "employee_opening_ytd_balances_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_documents" ADD CONSTRAINT "employee_prior_employment_documents_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_documents" ADD CONSTRAINT "employee_prior_employment_documents_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_payroll_statutory_overrides" ADD CONSTRAINT "employee_payroll_statutory_overrides_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "core"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_payroll_statutory_overrides" ADD CONSTRAINT "employee_payroll_statutory_overrides_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_annual_payroll_projections" ADD CONSTRAINT "employee_annual_payroll_projections_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_annual_payroll_projections" ADD CONSTRAINT "employee_annual_payroll_projections_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_year_adjustments" ADD CONSTRAINT "employee_tax_year_adjustments_enteredByUserId_fkey" FOREIGN KEY ("enteredByUserId") REFERENCES "core"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_year_adjustments" ADD CONSTRAINT "employee_tax_year_adjustments_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_earning_treatment_overrides" ADD CONSTRAINT "employee_earning_treatment_overrides_enteredByUserId_fkey" FOREIGN KEY ("enteredByUserId") REFERENCES "core"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_earning_treatment_overrides" ADD CONSTRAINT "employee_earning_treatment_overrides_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_supersedesAccountId_fkey" FOREIGN KEY ("supersedesAccountId") REFERENCES "payroll"."employee_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_payroll_allocations" ADD CONSTRAINT "employee_payroll_allocations_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_payments" ADD CONSTRAINT "payroll_payments_generatedByUserId_fkey" FOREIGN KEY ("generatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_payments" ADD CONSTRAINT "payroll_payments_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_payment_allocations" ADD CONSTRAINT "payroll_payment_allocations_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_replacementBatchId_fkey" FOREIGN KEY ("replacementBatchId") REFERENCES "payroll"."ach_payment_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_preparedByUserId_fkey" FOREIGN KEY ("preparedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_releasedByUserId_fkey" FOREIGN KEY ("releasedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_reconciledByUserId_fkey" FOREIGN KEY ("reconciledByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_supersedesBatchId_fkey" FOREIGN KEY ("supersedesBatchId") REFERENCES "payroll"."ach_payment_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."nis_class_z_rates" ADD CONSTRAINT "nis_class_z_rates_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."nis_class_z_rates" ADD CONSTRAINT "nis_class_z_rates_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."paye_tax_configs" ADD CONSTRAINT "paye_tax_configs_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_periods" ADD CONSTRAINT "payroll_periods_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."pay_runs" ADD CONSTRAINT "pay_runs_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."pay_runs" ADD CONSTRAINT "pay_runs_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."pay_runs" ADD CONSTRAINT "pay_runs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payslips" ADD CONSTRAINT "payslips_excludedByUserId_fkey" FOREIGN KEY ("excludedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payslips" ADD CONSTRAINT "payslips_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_line_items" ADD CONSTRAINT "payroll_line_items_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications"."email_deliveries" ADD CONSTRAINT "email_deliveries_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

