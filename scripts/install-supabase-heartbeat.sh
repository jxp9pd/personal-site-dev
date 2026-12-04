#!/usr/bin/env bash
# Run as root on the Hetzner host from a checkout; safe to repeat.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
test "$(id -u)" = 0
test -f /var/www/personal-site-dev/scripts/supabase-heartbeat.py
test -f /etc/vestaboard-history.env
install -m 644 services/supabase-heartbeat/supabase-heartbeat.service /etc/systemd/system/supabase-heartbeat.service
install -m 644 services/supabase-heartbeat/supabase-heartbeat.timer /etc/systemd/system/supabase-heartbeat.timer
systemctl daemon-reload
systemctl enable --now supabase-heartbeat.timer
systemctl list-timers supabase-heartbeat.timer --no-pager
