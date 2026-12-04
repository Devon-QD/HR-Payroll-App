# Tiny helper for copying backups to a Windows share / NAS with smbclient,
# so the server needs no system changes (no mounts, no sudo, no packages).
# Build: ~/.local/lib/host-guard/safe-build.sh -- -q -t hr-backup-smb:1 deploy/backup/smb
FROM alpine:3.20
RUN apk add --no-cache samba-client coreutils \
 && adduser -D -u 1000 backup
USER backup
WORKDIR /work
