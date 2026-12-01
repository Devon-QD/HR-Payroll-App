# shellcheck shell=bash
# Shared helpers for hr-backup.sh and hr-backup-check.sh. Source, don't run.

# notify_admins SEVERITY TITLE MESSAGE DEDUPE_KEY
#   Adds an in-app notification for every active System Administrator,
#   at most once per DEDUPE_KEY (relatedType BACKUP_ALERT). Insert-only:
#   it never changes or removes existing rows. Never fails the caller.
notify_admins() {
  local severity="$1" title="$2" message="$3" key="$4"
  docker exec -i "${DB_CONTAINER:-turhc-connect-postgres}" \
    psql -U "${DB_USER:-turhc_connect}" -d "${DB_NAME:-turhc_connect}" -q -v ON_ERROR_STOP=1 \
      -v sev="$severity" -v title="$title" -v msg="$message" -v key="$key" >/dev/null 2>&1 <<'SQL' || true
WITH existing AS (
  SELECT 1 FROM notifications.notifications
  WHERE "relatedType" = 'BACKUP_ALERT' AND "relatedId" = :'key'
), created AS (
  INSERT INTO notifications.notifications (id, title, message, severity, "moduleKey", "actionUrl", "relatedType", "relatedId", "createdAt")
  SELECT 'bkp' || md5(:'key'), :'title', :'msg', CAST(:'sev' AS notifications."NotificationSeverity"),
         'administration', '/administration', 'BACKUP_ALERT', :'key', now()
  WHERE NOT EXISTS (SELECT 1 FROM existing)
  RETURNING id
)
INSERT INTO notifications.notification_recipients ("notificationId", "userId", status, "createdAt", "updatedAt")
SELECT c.id, u.id, 'UNREAD', now(), now()
FROM created c
JOIN core.users u ON u."isActive" = true AND u."archivedAt" IS NULL
WHERE EXISTS (
  SELECT 1 FROM core.user_roles ur JOIN core.roles r ON r.id = ur."roleId"
  WHERE ur."userId" = u.id AND ur.status = 'ACTIVE' AND r.code IN ('SYSTEM_ADMINISTRATOR', 'SUPER_ADMINISTRATOR')
);
SQL
}
