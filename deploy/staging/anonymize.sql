-- Staging anonymisation. Runs ONLY against the staging database, on a fresh
-- restore of a production backup. Never run this against production.
--
-- Replaces people's identities with fictional ones, scrubs every text/JSON
-- column for real names, emails, phones and statutory numbers, clears free
-- text, audit payloads, sessions and the email outbox, then proves no real
-- value remains. Pay amounts are kept so payroll behaves realistically;
-- staging access is restricted to administrators.
--
-- psql variables: pwhash (scrypt hash of the staging password).
\set ON_ERROR_STOP on

DO $guard$
BEGIN
  IF current_database() NOT LIKE '%staging%' THEN
    RAISE EXCEPTION 'Refusing to anonymise database %: name must contain "staging"', current_database();
  END IF;
END
$guard$;

BEGIN;
-- Signed workflow decisions are append-only in the app (a trigger refuses
-- any change). This copy is staging's own, so the trigger is lifted inside
-- this transaction while names and words are taken out, and put back at the
-- end; if anything fails, the rollback restores it too.
ALTER TABLE core.workflow_decisions DISABLE TRIGGER workflow_decisions_no_update;

CREATE SCHEMA staging_anon;

-- 1. Fictional identity per employee -------------------------------------------
CREATE TABLE staging_anon.map AS
SELECT e.id,
       row_number() OVER (ORDER BY e."employeeNumber", e.id) AS n,
       e."firstName" rf, e."middleName" rm, e."lastName" rl, e."preferredName" rp,
       e."workEmail" rwe, e."personalEmail" rpe, e.phone rph, e."nisNumber" rnis,
       e."birNumber" rbir, e."idNumber" rid, e."emergencyContactName" rec,
       e."emergencyContactPhone" recp, e.address raddr
FROM hr.employees e;

ALTER TABLE staging_anon.map ADD COLUMN ff text, ADD COLUMN fl text;
UPDATE staging_anon.map SET
  ff = (ARRAY['Avery','Riley','Jordan','Morgan','Taylor','Casey','Jamie','Quinn','Drew','Sam',
              'Reese','Skyler','Rowan','Emerson','Hayden','Parker','Sage','Blake','Dakota','Kendall'])[1 + ((n - 1) % 20)],
  fl = (ARRAY['Stone','Chen','Brooks','Lee','Cruz','Patel','Rivers','Hart','Lane','Woods',
              'Grant','Fox','Wells','Reid','Shaw','Hale','Moss','Price','Vale','Frost'])[1 + (((n - 1) / 20 + (n - 1) * 7) % 20)];

-- A fictional name must never equal a real one (it would defeat the leak check).
CREATE TABLE staging_anon.real_names AS
  SELECT DISTINCT x FROM (
    SELECT unnest(ARRAY[rf, rl, rp, rm]) x FROM staging_anon.map
    UNION SELECT unnest(ARRAY["firstName", "lastName"]) FROM core.users
  ) r WHERE x IS NOT NULL;
UPDATE staging_anon.map m SET fl = (ARRAY['Thistlewood','Ravensworth','Quillfeather','Marrowby','Fenwickley'])[1 + (m.n % 5)::int]
  WHERE EXISTS (SELECT 1 FROM staging_anon.real_names r WHERE position(r.x IN m.fl) > 0 OR position(m.fl IN r.x) > 0);
UPDATE staging_anon.map m SET ff = (ARRAY['Wrenna','Calloway','Ottilie','Peregrin','Sorrel'])[1 + (m.n % 5)::int]
  WHERE EXISTS (SELECT 1 FROM staging_anon.real_names r WHERE position(r.x IN m.ff) > 0 OR position(m.ff IN r.x) > 0);

-- 2. Real → fake string pairs (only strings of 4+ characters) ------------------
CREATE TABLE staging_anon.pairs (real text PRIMARY KEY, fake text NOT NULL);
INSERT INTO staging_anon.pairs (real, fake)
SELECT DISTINCT ON (real) real, fake FROM (
  SELECT concat_ws(' ', rf, rm, rl) real, ff || ' ' || fl fake, 1 pri FROM staging_anon.map
  UNION ALL SELECT rf || ' ' || rl, ff || ' ' || fl, 2 FROM staging_anon.map
  UNION ALL SELECT rl || ', ' || rf, fl || ', ' || ff, 3 FROM staging_anon.map
  UNION ALL SELECT rl || ' ' || rf, fl || ' ' || ff, 4 FROM staging_anon.map
  UNION ALL SELECT rl || '_' || rf, 'employee', 5 FROM staging_anon.map
  UNION ALL SELECT coalesce(rp, rf) || ' ' || rl, ff || ' ' || fl, 6 FROM staging_anon.map
  UNION ALL SELECT rwe, 'emp' || lpad(n::text, 3, '0') || '@staging.invalid', 7 FROM staging_anon.map
  UNION ALL SELECT rpe, 'emp' || lpad(n::text, 3, '0') || '.home@staging.invalid', 8 FROM staging_anon.map
  UNION ALL SELECT rph, '+1 868 555 ' || lpad(n::text, 4, '0'), 9 FROM staging_anon.map
  UNION ALL SELECT recp, '+1 868 555 9' || lpad(n::text, 3, '0'), 10 FROM staging_anon.map
  UNION ALL SELECT rnis, lpad((90000000 + n)::text, 8, '0'), 11 FROM staging_anon.map
  UNION ALL SELECT rbir, lpad((99900000 + n)::text, 8, '0'), 12 FROM staging_anon.map
  UNION ALL SELECT rid, 'STG' || lpad(n::text, 6, '0'), 13 FROM staging_anon.map
  UNION ALL SELECT rec, 'Emergency Contact ' || n, 14 FROM staging_anon.map
  UNION ALL SELECT raddr, 'Staging address ' || n, 15 FROM staging_anon.map
  UNION ALL SELECT u.email, 'user' || lpad(row_number() OVER (ORDER BY u.email)::text, 3, '0') || '@staging.invalid', 16 FROM core.users u
  UNION ALL SELECT u."firstName" || ' ' || u."lastName", 'Staging User ' || row_number() OVER (ORDER BY u.id), 17
    FROM core.users u WHERE u."employeeId" IS NULL
  -- Single names last (lowest priority, applied after the longer forms).
  UNION ALL SELECT rl, fl, 20 FROM staging_anon.map
  UNION ALL SELECT rf, ff, 21 FROM staging_anon.map
  UNION ALL SELECT rp, ff, 22 FROM staging_anon.map
  UNION ALL SELECT rm, 'M', 23 FROM staging_anon.map
  UNION ALL SELECT u."lastName", 'User', 24 FROM core.users u WHERE u."employeeId" IS NULL
  UNION ALL SELECT u."firstName", 'Staging', 25 FROM core.users u WHERE u."employeeId" IS NULL
) p
WHERE real IS NOT NULL AND length(btrim(real)) >= 4
ORDER BY real, pri;

-- Longest first so "First Middle Last" is replaced before "First Last".
CREATE FUNCTION staging_anon.scrub(v text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  FOR r IN SELECT real, fake FROM staging_anon.pairs ORDER BY length(real) DESC LOOP
    IF position(r.real IN v) > 0 THEN v := replace(v, r.real, r.fake); END IF;
  END LOOP;
  RETURN v;
END $$;

-- 3. Storage paths: employee folders "<n>-<Name>" → "<n>-employee" ------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT table_schema s, table_name t, column_name col FROM information_schema.columns
           WHERE table_schema IN ('core','hr','payroll','notifications','audit','assets')
             AND column_name ~* 'storagekey$' LOOP
    EXECUTE format($f$UPDATE %I.%I SET %I = regexp_replace(%I, '(^|/)([0-9]+)-[^/]+', '\1\2-employee', 'g') WHERE %I IS NOT NULL$f$,
                   c.s, c.t, c.col, c.col, c.col);
  END LOOP;
END $$;

-- 4. Scrub every remaining text / JSON column ----------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT table_schema s, table_name t, column_name col, data_type dt FROM information_schema.columns
           WHERE table_schema IN ('core','hr','payroll','notifications','audit','assets')
             AND data_type IN ('text','character varying','json','jsonb')
             AND column_name !~* '(^id$|id$|passwordhash$|checksum|sha256)' LOOP
    IF c.dt IN ('json','jsonb') THEN
      EXECUTE format('UPDATE %I.%I SET %I = staging_anon.scrub(%I::text)::%s WHERE %I IS NOT NULL',
                     c.s, c.t, c.col, c.col, c.dt, c.col);
    ELSE
      EXECUTE format('UPDATE %I.%I SET %I = staging_anon.scrub(%I) WHERE %I IS NOT NULL',
                     c.s, c.t, c.col, c.col, c.col);
    END IF;
  END LOOP;
END $$;

-- 5. Structured identity fields ------------------------------------------------
UPDATE hr.employees e SET
  "firstName" = m.ff, "lastName" = m.fl, "middleName" = NULL, "preferredName" = NULL,
  "workEmail" = 'emp' || lpad(m.n::text, 3, '0') || '@staging.invalid',
  "personalEmail" = NULL,
  phone = '+1 868 555 ' || lpad(m.n::text, 4, '0'),
  address = 'Staging address ' || m.n,
  "emergencyContactName" = CASE WHEN e."emergencyContactName" IS NULL THEN NULL ELSE 'Emergency Contact ' || m.n END,
  "emergencyContactPhone" = CASE WHEN e."emergencyContactPhone" IS NULL THEN NULL ELSE '+1 868 555 9' || lpad(m.n::text, 3, '0') END,
  "dateOfBirth" = CASE WHEN e."dateOfBirth" IS NULL THEN NULL
                       ELSE make_date(extract(year FROM e."dateOfBirth")::int, 1 + (m.n % 12)::int, 1 + (m.n % 27)::int) END,
  "nisNumber" = CASE WHEN e."nisNumber" IS NULL THEN NULL ELSE lpad((90000000 + m.n)::text, 8, '0') END,
  "birNumber" = CASE WHEN e."birNumber" IS NULL THEN NULL ELSE lpad((99900000 + m.n)::text, 8, '0') END,
  "idNumber"  = CASE WHEN e."idNumber" IS NULL THEN NULL ELSE 'STG' || lpad(m.n::text, 6, '0') END
FROM staging_anon.map m WHERE m.id = e.id;

UPDATE core.users u SET
  "firstName" = coalesce(m.ff, 'Staging'),
  "lastName"  = coalesce(m.fl, 'User ' || x.n),
  email = CASE WHEN m.id IS NOT NULL THEN 'emp' || lpad(m.n::text, 3, '0') || '@staging.invalid'
               ELSE 'user' || lpad(x.n::text, 3, '0') || '@staging.invalid' END,
  "passwordHash" = :'pwhash',
  "mustChangePassword" = false, "failedLoginAttempts" = 0, "lockedUntil" = NULL, "lastLoginAt" = NULL
FROM (SELECT u2.id, u2."employeeId", row_number() OVER (ORDER BY u2.id) n FROM core.users u2) x
LEFT JOIN staging_anon.map m ON m.id = x."employeeId"
WHERE x.id = u.id;

UPDATE payroll.payslips p SET "employeeName" = m.ff || ' ' || m.fl,
  "nisNumber" = CASE WHEN p."nisNumber" IS NULL THEN NULL ELSE lpad((90000000 + m.n)::text, 8, '0') END,
  "birNumber" = CASE WHEN p."birNumber" IS NULL THEN NULL ELSE lpad((99900000 + m.n)::text, 8, '0') END
FROM staging_anon.map m WHERE m.id = p."employeeId";

UPDATE payroll.employee_bank_accounts b SET "accountHolderName" = m.ff || ' ' || m.fl, nickname = NULL
FROM staging_anon.map m WHERE m.id = b."employeeId";
UPDATE payroll.payroll_payment_allocations SET "beneficiaryName" = 'Staging beneficiary' WHERE "beneficiaryName" IS NOT NULL;
UPDATE payroll.ach_payment_batch_details d SET "employeeName" = a."beneficiaryName"
FROM payroll.payroll_payment_allocations a WHERE a.id = d."payrollPaymentAllocationId";
UPDATE payroll.employee_prior_employment_ytds SET "employerName" = 'Previous employer', "employerBirNumber" = NULL;
UPDATE core.organizations SET name = '[STAGING] ' || name WHERE name NOT LIKE '[STAGING]%';

-- Every emergency contact (v0.84.0+: several per person). Only the first is
-- mirrored on the employee and known to the pairs above, so overwrite the
-- list outright. Skipped on backups taken before the table existed.
DO $$
BEGIN
  IF to_regclass('hr.employee_emergency_contacts') IS NOT NULL THEN
    UPDATE hr.employee_emergency_contacts c SET
      name = CASE WHEN c.name IS NULL THEN NULL ELSE 'Emergency Contact ' || m.n || CASE WHEN c.position > 0 THEN '-' || (c.position + 1) ELSE '' END END,
      phone = CASE WHEN c.phone IS NULL THEN NULL ELSE '+1 868 555 9' || lpad(m.n::text, 3, '0') END
    FROM staging_anon.map m WHERE m.id = c."employeeId";
  END IF;
END $$;

-- Assumption of duty forms keep the names as signed.
DO $$
BEGIN
  IF to_regclass('hr.duty_sign_offs') IS NOT NULL THEN
    UPDATE hr.duty_sign_offs SET
      "employeeSignedName" = CASE WHEN "employeeSignedName" IS NULL THEN NULL ELSE 'Staging signature' END,
      "supervisorSignedName" = CASE WHEN "supervisorSignedName" IS NULL THEN NULL ELSE 'Staging signature' END,
      details = details || '{"name": "Staging person", "supervisor": "Staging supervisor"}'::jsonb;
  END IF;
END $$;

-- 6. Free text, audit payloads, outbox, sessions -------------------------------
-- Signed workflow decisions: names and words out (trigger lifted above).
UPDATE core.workflow_decisions SET
  "actorName" = 'Staging signer',
  "onBehalfOfName" = CASE WHEN "onBehalfOfName" IS NULL THEN NULL ELSE 'Staging signer' END,
  "statement" = 'Staging statement',
  "authorityReference" = CASE WHEN "authorityReference" IS NULL THEN NULL ELSE 'Staging reference' END;
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT table_schema s, table_name t, column_name col FROM information_schema.columns
           WHERE table_schema IN ('core','hr','payroll','assets')
             AND data_type IN ('text','character varying')
             AND column_name ~* '(notes?|reason|comments?|body|decisioncomment|finaldecisioncomment|reviewnote|physicaldocumentnote|developmentplan|resolutionnote|approvalnote|addenda)$'
             AND column_name !~* 'template' LOOP
    EXECUTE format($f$UPDATE %I.%I SET %I = 'Staging text' WHERE %I IS NOT NULL AND %I <> ''$f$,
                   c.s, c.t, c.col, c.col, c.col);
  END LOOP;
  FOR c IN SELECT table_schema s, table_name t, column_name col FROM information_schema.columns
           WHERE table_schema IN ('hr','payroll','assets') AND column_name ~* 'filename$' LOOP
    EXECUTE format($f$UPDATE %I.%I SET %I = 'document' || coalesce(substring(%I from '(\.[A-Za-z0-9]+)$'), '') WHERE %I IS NOT NULL$f$,
                   c.s, c.t, c.col, c.col, c.col);
  END LOOP;
END $$;

UPDATE audit.audit_events SET "oldValues" = NULL, "newValues" = NULL, "ipAddress" = NULL, "userAgent" = NULL, "clientHostName" = NULL;
DELETE FROM notifications.email_delivery_attempts;
DELETE FROM notifications.email_deliveries;
DELETE FROM core.user_sessions;
DELETE FROM core.user_auth_tokens;
DELETE FROM core.auth_rate_limits;
-- Direct messages are private and encrypted with production's key, which
-- staging never has: they could not be read here and must not be copied.
-- Deleting the conversations removes their keys, participants and messages
-- (ON DELETE CASCADE); per-person archive marks for them go too.
DELETE FROM core.message_conversations;
DELETE FROM core.user_archives WHERE kind = 'CONVERSATION';
-- SMTP password and other sensitive settings must not carry over.
DELETE FROM core.domain_settings WHERE "settingCode" = 'notifications.smtp' OR "isSensitive" = true;

-- 7. Leak check: no real value may remain anywhere -----------------------------
DO $$
DECLARE c record; hits bigint; total bigint := 0;
BEGIN
  FOR c IN SELECT table_schema s, table_name t, column_name col, data_type dt FROM information_schema.columns
           WHERE table_schema IN ('core','hr','payroll','notifications','audit','assets')
             AND data_type IN ('text','character varying','json','jsonb') LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I x WHERE EXISTS (SELECT 1 FROM staging_anon.pairs p WHERE position(p.real IN x.%I::text) > 0)',
                   c.s, c.t, c.col) INTO hits;
    IF hits > 0 THEN
      RAISE WARNING 'leak: %.%.% (% rows)', c.s, c.t, c.col, hits;
      total := total + hits;
    END IF;
  END LOOP;
  IF total > 0 THEN
    RAISE EXCEPTION 'Anonymisation incomplete: % row(s) still contain real values', total;
  END IF;
  RAISE NOTICE 'Leak check passed: 0 rows contain real values (% pairs checked)', (SELECT count(*) FROM staging_anon.pairs);
END $$;

-- The mapping holds real values: remove it before committing.
DROP SCHEMA staging_anon CASCADE;
ALTER TABLE core.workflow_decisions ENABLE TRIGGER workflow_decisions_no_update;
COMMIT;
