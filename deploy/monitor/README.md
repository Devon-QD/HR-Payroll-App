# Server-down alert

`hr-heartbeat.sh` checks the sign-in page and the database every 5 minutes and opens a private link at an outside watcher (healthchecks.io). When the check-ins stop, or one says something failed, the watcher emails the people chosen there. No app, staff or pay details are sent.

1. At the watcher, add one check: period 5 minutes, grace time 10 minutes.
2. Save its ping link: `install -m 600 /dev/stdin ~/.config/hr-secrets/heartbeat-url`
3. `install -D -m 755 deploy/monitor/hr-heartbeat.sh ~/.local/lib/hr-monitor/hr-heartbeat.sh`
4. Cron: `*/5 * * * * $HOME/.local/lib/hr-monitor/hr-heartbeat.sh >> $HOME/.local/state/hr-heartbeat.log 2>&1`
5. Prove it: `~/.local/lib/hr-monitor/hr-heartbeat.sh --test-alert` sends one warning. The next check-in clears it.

Remove the cron line to stop it, and pause the check at the watcher.
