#!/usr/bin/env bash
# Per-row fingerprint of every table outside the new employee_profile_photos table:
# "<table>|<primary id>|<md5 of the whole row>". Run before and after a
# migration, then compare with row-fingerprint-diff.sh to prove that existing
# rows were neither changed nor deleted (only inserts are allowed).
#   scripts/record-v2/row-fingerprint.sh <postgres-container> <db> <user> > before.txt
set -euo pipefail
C="$1"; DB="$2"; U="$3"
docker exec "$C" psql -U "$U" -d "$DB" -At -c "
  select format('%I.%I', t.schemaname, t.tablename),
         exists (select 1 from information_schema.columns c
                 where c.table_schema = t.schemaname and c.table_name = t.tablename and c.column_name = 'id')
  from pg_tables t
  where t.schemaname in ('core','hr','payroll','notifications','audit','assets')
    and t.tablename <> 'employee_profile_photos'
  order by 1" |
while IFS='|' read -r t hasid; do
  if [ "$hasid" = "t" ]; then key="x.id::text"; else key="md5(x::text)"; fi
  docker exec "$C" psql -U "$U" -d "$DB" -At -c "select '$t', $key, md5(x::text) from $t x order by 2"
done
