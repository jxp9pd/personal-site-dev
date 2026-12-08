#!/usr/bin/env python3
"""Issue a single lightweight Supabase read to keep Free-tier projects active.

supabase-heartbeat.timer runs this every 6 hours on the Hetzner host.
"""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'services' / 'vestaboard'))
from supabase_rest import SupabaseClient, SupabaseUnavailable

DEFAULT_TABLE = 'vestaboard_messages'


def heartbeat(client, table=DEFAULT_TABLE):
    client.request('GET', client.table_url(table) + '?select=id&limit=1', limit=256)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('--table', default=DEFAULT_TABLE)
    args = parser.parse_args(argv)
    now = datetime.now(timezone.utc).isoformat()
    client = SupabaseClient.from_environment(args.env_file)
    if client is None:
        print(f'{now} Supabase heartbeat failed: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured.',
              file=sys.stderr)
        return 1
    heartbeat(client, args.table)
    print(f'{now} Supabase heartbeat ok ({args.table}).', flush=True)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, SupabaseUnavailable):
        # Do not include response bodies or environment-file contents in logs.
        print('Supabase heartbeat failed: check connectivity and /etc/vestaboard-history.env.', file=sys.stderr)
        sys.exit(1)
