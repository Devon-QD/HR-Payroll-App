# host-guard: build safety on the shared server

This server (16 cores, about 14 GiB RAM, 4 GiB swap) runs several things at once:
- the production and staging apps and their databases
- Portainer
- other applications
- several AI development sessions

On 1 Dec 2026 two image builds overlapped. The kernel's out-of-memory killer then stopped build workers and a Claude session. Each `next build` used a 6 GB heap and started about 15 workers of 200–450 MB each.

host-guard makes the rules automatic instead of relying on anyone remembering them.

## Rules (owner policy)

- **One image build at a time** on this host. A shared lock covers every repository, worktree and session.
- **Check resources before building:** available RAM (at least **8 GiB** for a full Next.js production build), free disk, and any build already running. If anything is short, **defer** instead of risking an out-of-memory event.
- **Limit what a build may use:**
  - Node heap: `BUILD_HEAP_MB`, default 6144.
  - `next build` workers: `NEXT_BUILD_CPUS`, default 4.
  - Builds also run at lower CPU and disk priority (`nice` / `ionice`).
- **Never free memory by stopping another agent's processes or any running container**, unless the owner explicitly approves it.
- **Protect** production and staging databases, Docker volumes and deployed apps. Don't change SSH, firewall, networking or system security settings without approval.
- **Record** every build attempt: the result, how long it took, the lowest available memory during the build, and any out-of-memory kills.
- **Keep a recoverable git checkpoint** before each build.
- **Never push, merge or deploy to production** without explicit owner authorisation.

## What's installed

| File | Installed at | Purpose |
|---|---|---|
| `resource-check.sh` | `~/.local/lib/host-guard/` | Prints available memory, swap, free disk, builds already running and out-of-memory kills since boot. Exit 0 = go, 75 = defer. `--json` for logs. |
| `safe-build.sh` | `~/.local/lib/host-guard/` | **The only sanctioned way to run `docker build`.** It: takes the host-wide lock (`~/.local/state/host-guard/build.lock`), runs the resource check, records a git checkpoint (`refs/checkpoints/build-<UTC>`, made with `git stash create`, so the working tree is untouched), runs `nice ionice docker build …`, samples memory every 2 s, and appends a line to `~/.local/state/host-guard/builds.jsonl`. |
| `claude-build-hook.sh` | `~/.local/lib/host-guard/` | Claude Code hook, registered in `~/.claude/settings.json`, so it applies to every Claude Code session for this user on the host. It **blocks** `docker build`, `docker buildx build`, `docker compose build` / `up --build`, `next build` and `npm run build` unless the command goes through `safe-build.sh`. Text inside quotes or heredocs is ignored. |
| `guard.env` (example below) | `~/.config/host-guard/guard.env` | Thresholds and optional limits. |

Install or update after a change in this folder. Always use the install script: it swaps each file in a single step, so a build already running isn't affected. Never edit the installed copies in place.

```bash
deploy/host-guard/install.sh
```

## Use

```bash
~/.local/lib/host-guard/resource-check.sh
```

```bash
~/.local/lib/host-guard/safe-build.sh -- -q -t turhc-connect-app:staging .
```

```bash
~/.local/lib/host-guard/safe-build.sh --wait 600 -- -t turhc-connect-app:staging .
```

The third form waits up to 10 minutes for the lock.

- **Exit 75 means deferred.** Do not retry in a tight loop. Wait for the other build to finish, or for memory to recover.
- **Build log:** `tail ~/.local/state/host-guard/builds.jsonl`.

`guard.env`:

```bash
HOST_GUARD_MIN_MEM_GIB=8
HOST_GUARD_MIN_DISK_GIB=15
HOST_GUARD_WAIT_SECONDS=0
#HOST_GUARD_BUILD_HEAP_MB=4096
#HOST_GUARD_NEXT_BUILD_CPUS=2
#HOST_GUARD_BUILDER_MEMORY=8g
```

## Limits and known gaps

- **Portainer builds** (Pull and redeploy) do not go through `safe-build.sh`.
  - `safe-build.sh` still sees them as a running build and defers.
  - The Dockerfile defaults (6 GB heap, 4 workers) apply to Portainer builds too.
  - Avoid redeploying in Portainer while an agent build is running.
- **Memory limits:** BuildKit ignores `docker build --memory`, so by default the limits come from the Node heap cap and the worker cap.
  - For a hard ceiling, set `HOST_GUARD_BUILDER_MEMORY=8g`. Builds then run in a separate BuildKit container limited to that much RAM, with no swap. If a build overruns, only that build's processes are killed.
- **Other heavy jobs** are not gated yet: a full `tsc` typecheck needs about 4–6 GB, and a full `vitest` run needs about 2–3 GB. Run `resource-check.sh --ignore-active-builds --min-mem-gib 6` first, and never run them at the same time as a build.
- **The 8 GiB threshold is provisional.** Revisit it once `builds.jsonl` shows real peak usage.
