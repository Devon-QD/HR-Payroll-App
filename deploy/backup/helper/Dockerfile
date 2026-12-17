# The install stack's backup helper (docker-compose.install.yml → helper):
# the server's backup and update scripts with the tools they need (git for
# downloading a release in hr-update.sh). Build context: repo root.
FROM docker:29-cli
RUN apk add --no-cache bash coreutils curl findutils git gnupg grep python3 rsync samba-client tar util-linux
WORKDIR /opt/hr
COPY deploy/backup/hr-backup-lib.sh deploy/backup/hr-backup.sh deploy/backup/hr-backup-poll.sh \
     deploy/backup/hr-restore.sh deploy/backup/hr-update.sh deploy/backup/hr-image-clean.sh \
     deploy/backup/decrypt-share-password.mjs deploy/backup/rekey-restored.mjs \
     deploy/backup/helper/helper.sh ./
RUN chmod 755 ./*.sh
# No entrypoint: the scripts also run this image for one-off file copies.
ENTRYPOINT []
CMD ["/opt/hr/helper.sh"]
HEALTHCHECK --interval=60s --timeout=5s --start-period=120s --retries=3 \
  CMD test -n "$(find /state/alive -mmin -180 2>/dev/null)"
