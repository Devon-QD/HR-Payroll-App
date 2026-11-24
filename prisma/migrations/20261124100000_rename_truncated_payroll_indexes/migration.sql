-- RenameIndex
ALTER INDEX "payroll"."employee_annual_payroll_projections_employeeId_taxYear_status_i" RENAME TO "employee_annual_payroll_projections_employeeId_taxYear_stat_idx";

-- RenameIndex
ALTER INDEX "payroll"."employee_annual_payroll_projections_employeeId_taxYear_version_" RENAME TO "employee_annual_payroll_projections_employeeId_taxYear_vers_key";

-- RenameIndex
ALTER INDEX "payroll"."employee_annual_payroll_projections_organizationId_taxYear_stat" RENAME TO "employee_annual_payroll_projections_organizationId_taxYear__idx";

-- RenameIndex
ALTER INDEX "payroll"."employee_earning_treatment_overrides_employeeId_componentDefini" RENAME TO "employee_earning_treatment_overrides_employeeId_componentDe_idx";

-- RenameIndex
ALTER INDEX "payroll"."employee_earning_treatment_overrides_organizationId_employeeId_" RENAME TO "employee_earning_treatment_overrides_organizationId_employe_idx";

-- RenameIndex
ALTER INDEX "payroll"."employee_payroll_recurring_items_organizationId_isActive_startD" RENAME TO "employee_payroll_recurring_items_organizationId_isActive_st_idx";

-- RenameIndex
ALTER INDEX "payroll"."employee_payroll_statutory_overrides_organizationId_taxYear_sta" RENAME TO "employee_payroll_statutory_overrides_organizationId_taxYear_idx";

-- RenameIndex
ALTER INDEX "payroll"."gratuity_accrual_entries_organizationId_periodYear_periodMonth_" RENAME TO "gratuity_accrual_entries_organizationId_periodYear_periodMo_idx";

