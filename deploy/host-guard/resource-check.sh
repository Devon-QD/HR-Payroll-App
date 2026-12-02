#!/usr/bin/env bash
# Host resource gate for heavy work (image builds, full typechecks).
#   resource-check.sh [--min-mem-gib N] [--min-disk-gib N] [--json] [--ignore-active-builds]
# Exit 0 = OK to proceed, 75 = defer (not enough resources / another build running).
# Defaults come from ~/.config/host-guard/guard.env (HOST_GUARD_MIN_MEM_GIB, HOST_GUARD_MIN_DISK_GIB).
set -uo pipefail
[ -f "$HOME/.config/host-guard/guard.env" ] && . "$HOME/.config/host-guard/guard.env"
MIN_MEM_GIB="${HOST_GUARD_MIN_MEM_GIB:-8}"
MIN_DISK_GIB="${HOST_GUARD_MIN_DISK_GIB:-15}"
JSON=0; IGNORE_BUILDS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --min-mem-gib) MIN_MEM_GIB="$2"; shift 2 ;;
    --min-disk-gib) MIN_DISK_GIB="$2"; shift 2 ;;
    --json) JSON=1; shift ;;
    --ignore-active-builds) IGNORE_BUILDS=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

kb() { awk -v k="$1" '$1==k":"{print $2}' /proc/meminfo; }
mem_avail_mib=$(( $(kb MemAvailable) / 1024 ))
swap_free_mib=$(( $(kb SwapFree) / 1024 ))
swap_total_mib=$(( $(kb SwapTotal) / 1024 ))
disk_free_gib=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
oom_kills=$(awk '$1=="oom_kill"{print $2}' /proc/vmstat)
# Image builds in progress anywhere on the host (any repo, worktree, session or Portainer).
active=$(pgrep -fa 'buildkit/executor|buildkit-runc|docker(-buildx)? (buildx )?build |docker compose .*(build|--build)|next build' 2>/dev/null \
  | grep -vE "^($$|$PPID) " | grep -v -e 'resource-check' -e 'safe-build' -e pgrep | wc -l)

reasons=()
[ "$mem_avail_mib" -lt $(( MIN_MEM_GIB * 1024 )) ] && reasons+=("available memory ${mem_avail_mib} MiB < ${MIN_MEM_GIB} GiB")
[ "$disk_free_gib" -lt "$MIN_DISK_GIB" ] && reasons+=("free disk ${disk_free_gib} GiB < ${MIN_DISK_GIB} GiB")
[ "$IGNORE_BUILDS" -eq 0 ] && [ "$active" -gt 0 ] && reasons+=("${active} build process(es) already running")

ok=true; [ ${#reasons[@]} -gt 0 ] && ok=false
if [ "$JSON" -eq 1 ]; then
  printf '{"ok":%s,"memAvailableMiB":%s,"swapFreeMiB":%s,"swapTotalMiB":%s,"diskFreeGiB":%s,"activeBuilds":%s,"oomKills":%s,"minMemGiB":%s,"reasons":"%s"}\n' \
    "$ok" "$mem_avail_mib" "$swap_free_mib" "$swap_total_mib" "$disk_free_gib" "$active" "$oom_kills" "$MIN_MEM_GIB" "$(IFS=';'; echo "${reasons[*]:-}")"
else
  echo "memory available ${mem_avail_mib} MiB · swap free ${swap_free_mib}/${swap_total_mib} MiB · disk free ${disk_free_gib} GiB · active builds ${active} · OOM kills since boot ${oom_kills}"
  for r in "${reasons[@]:-}"; do [ -n "$r" ] && echo "DEFER: $r"; done
fi
$ok && exit 0 || exit 75
