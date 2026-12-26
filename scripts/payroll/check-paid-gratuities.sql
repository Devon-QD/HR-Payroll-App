-- Gratuities marked paid that no payslip shows as paid. READ ONLY: it changes nothing.
--
-- No rows means every paid gratuity has its line on a posted payslip.
-- A row is something to look at, not proof the person is owed money: the
-- gratuity may have been paid another way.
--
-- Run it on the server, from the folder this file is in:
--   docker exec -i turhc-connect-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < check-paid-gratuities.sql
BEGIN TRANSACTION READ ONLY;

WITH paid AS (
  SELECT g.*,
         count(*) OVER (PARTITION BY g."payRunId", g."employeeId") AS on_run
  FROM payroll.employee_gratuity_settlements g
  WHERE g.status = 'PAID'
),
checked AS (
  SELECT p.*,
         (SELECT count(*)
            FROM payroll.payroll_line_items l
            JOIN payroll.payslips s ON s.id = l."payslipId"
           WHERE l."payRunId" = p."payRunId" AND l."employeeId" = p."employeeId"
             AND l.code = 'GRATUITY' AND s.status = 'POSTED') AS lines,
         EXISTS (SELECT 1 FROM payroll.payslips s
                  WHERE s."payRunId" = p."payRunId" AND s."employeeId" = p."employeeId"
                    AND s.status = 'EXCLUDED') AS left_out
  FROM paid p
)
SELECT e."employeeNumber"  AS "Employee",
       e."firstName" || ' ' || e."lastName" AS "Name",
       r."runNumber"       AS "Pay run",
       c."paidAt"::date    AS "Marked paid",
       c."grossAmount"     AS "Gratuity",
       c."taxAmount"       AS "Tax",
       c."netAmount"       AS "To the person",
       CASE
         WHEN c."payRunId" IS NULL THEN 'Not linked to a pay run'
         WHEN c.left_out THEN 'The person was left out of that pay run'
         WHEN c.lines = 0 THEN 'Their payslip has no gratuity on it'
         ELSE 'Fewer gratuity lines than gratuities marked paid'
       END                 AS "What to check"
FROM checked c
JOIN hr.employees e ON e.id = c."employeeId"
LEFT JOIN payroll.pay_runs r ON r.id = c."payRunId"
WHERE c."payRunId" IS NULL OR c.lines < c.on_run
ORDER BY c."paidAt", e."employeeNumber";

ROLLBACK;
