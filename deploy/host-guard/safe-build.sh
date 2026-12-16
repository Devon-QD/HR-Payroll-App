#!/usr/bin/env bash
# The only sanctioned way to build a Docker image on this host.
#   safe-build.sh [--wait SECONDS] [--min-mem-gib N] -- <docker build arguments>
#   e.g. safe-build.sh -- -q -t turhc-connect-app:staging .
# Guarantees: one build at a time host-wide (shared lock), a resource gate
# before starting, a git checkpoint of the build context, nice/ionice, and a
# log line per attempt in ~/.local/state/host-guard/builds.jsonl
# (result, duration, lowest available memory, OOM kills during the build).
# Exit 75 = deferred (lock busy or resources short); otherwise docker's exit code.
set -uo pipefail
HG="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
[ -f "$HOME/.config/host-guard/guard.env" ] && . "$HOME/.config/host-guard/guard.env"
STATE="$HOME/.local/state/host-guard"; mkdir -p "$STATE"
LOCK="${HOST_GUARD_LOCK:-$STATE/build.lock}"; LOG="$STATE/builds.jsonl"
WAIT="${HOST_GUARD_WAIT_SECONDS:-0}"; MINMEM=()
while [ $# -gt 0 ]; do
  case "$1" in
    --wait) WAIT="$2"; shift 2 ;;
    --min-mem-gib) MINMEM=(--min-mem-gib "$2"); shift 2 ;;
    --) shift; break ;;
    *) break ;;
  esac
done
[ $# -gt 0 ] || { echo "usage: safe-build.sh [--wait S] [--min-mem-gib N] -- <docker build args>" >&2; exit 2; }

ts() { date -u +%Y-%m-%dT%H:%M:%SZ; }
repo="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
argstr="$(printf '%s ' "$@" | sed 's/"/\\"/g')"

exec 9>"$LOCK"
if ! flock -w "$WAIT" 9; then
  echo "host-guard: another build holds the host-wide lock ($LOCK); deferring." >&2
  printf '{"at":"%s","repo":"%s","result":"deferred","detail":"lock busy","args":"%s"}\n' "$(ts)" "$repo" "$argstr" >> "$LOG"; exit 75
fi
pre="$("$HG/resource-check.sh" --json "${MINMEM[@]}")"; rc=$?
echo "host-guard: $pre" >&2
if [ $rc -ne 0 ]; then
  echo "host-guard: not enough resources; build deferred (see reasons above)." >&2
  printf '{"at":"%s","repo":"%s","result":"deferred","detail":"resources","args":"%s","pre":%s}\n' "$(ts)" "$repo" "$argstr" "$pre" >> "$LOG"; exit 75
fi

# Recoverable checkpoint of the build context (does not touch the working tree).
checkpoint=""
if git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then
  sha="$(git -C "$repo" stash create "host-guard pre-build checkpoint" 2>/dev/null)"; [ -n "$sha" ] || sha="$(git -C "$repo" rev-parse HEAD)"
  checkpoint="refs/checkpoints/build-$(date -u +%Y%m%dT%H%M%SZ)"
  git -C "$repo" update-ref "$checkpoint" "$sha" && echo "host-guard: checkpoint $checkpoint -> ${sha:0:12}" >&2
fi

oom0=$(awk '$1=="oom_kill"{print $2}' /proc/vmstat)
samples="$(mktemp)"; ( while :; do awk '$1=="MemAvailable:"{print int($2/1024)}' /proc/meminfo >> "$samples"; sleep 2; done ) & sampler=$!
start=$(date +%s)
heap_args=(); [ -n "${HOST_GUARD_BUILD_HEAP_MB:-}" ] && heap_args+=(--build-arg "BUILD_HEAP_MB=$HOST_GUARD_BUILD_HEAP_MB")
cpu_args=(); [ -n "${HOST_GUARD_NEXT_BUILD_CPUS:-}" ] && cpu_args+=(--build-arg "NEXT_BUILD_CPUS=$HOST_GUARD_NEXT_BUILD_CPUS")
# Hard memory ceiling (opt-in, HOST_GUARD_BUILDER_MEMORY=8g): build in a
# dedicated BuildKit container limited to that much RAM, with no swap. An
# overrun then kills only build processes inside that cgroup, never other
# processes on the host. (The default "docker" builder ignores --memory.)
builder_args=(build)
if [ -n "${HOST_GUARD_BUILDER_MEMORY:-}" ]; then
  builder="host-guard-capped-${HOST_GUARD_BUILDER_MEMORY}"
  if ! docker buildx inspect "$builder" >/dev/null 2>&1; then
    docker buildx create --name "$builder" --driver docker-container \
      --driver-opt "memory=${HOST_GUARD_BUILDER_MEMORY},memory-swap=${HOST_GUARD_BUILDER_MEMORY}" >/dev/null \
      || { echo "host-guard: could not create capped builder $builder" >&2; exit 1; }
    echo "host-guard: created capped builder $builder" >&2
  fi
  builder_args=(buildx build --builder "$builder" --load)
  echo "host-guard: building in $builder (hard limit ${HOST_GUARD_BUILDER_MEMORY}, no swap)" >&2
fi
HOST_GUARD_BUILD=1 nice -n 10 ionice -c2 -n7 docker "${builder_args[@]}" "${heap_args[@]}" "${cpu_args[@]}" "$@"; rc=$?
kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null
# An idle BuildKit container keeps about 1.4 GB of RAM. Stop it while this
# script still holds the build lock, so no other build can be using it. Its
# cache stays on disk and the next build starts it again in a few seconds.
if [ -n "${builder:-}" ] && [ "${HOST_GUARD_KEEP_BUILDER:-}" != "1" ]; then
  docker buildx stop "$builder" >/dev/null 2>&1 && echo "host-guard: stopped idle builder $builder" >&2
fi
dur=$(( $(date +%s) - start )); minmem=$(sort -n "$samples" | head -1); rm -f "$samples"
oom1=$(awk '$1=="oom_kill"{print $2}' /proc/vmstat); oomd=$(( oom1 - oom0 ))
result=ok; [ $rc -ne 0 ] && result=failed
printf '{"at":"%s","repo":"%s","result":"%s","builderMemory":"%s","exit":%s,"durationS":%s,"minMemAvailableMiB":%s,"oomKillsDuring":%s,"checkpoint":"%s","args":"%s","pre":%s}\n' \
  "$(ts)" "$repo" "$result" "${HOST_GUARD_BUILDER_MEMORY:-none}" "$rc" "$dur" "${minmem:-null}" "$oomd" "$checkpoint" "$argstr" "$pre" >> "$LOG"
[ "$oomd" -gt 0 ] && echo "host-guard: WARNING: ${oomd} OOM kill(s) happened during this build (logged)." >&2
echo "host-guard: build ${result} in ${dur}s; lowest available memory ${minmem:-?} MiB; logged to $LOG" >&2
exit $rc
