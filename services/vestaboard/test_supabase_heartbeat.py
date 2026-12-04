import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from supabase_rest import SupabaseClient, SupabaseUnavailable
from test_helpers import Response


path = Path(__file__).resolve().parents[2] / 'scripts' / 'supabase-heartbeat.py'
spec = importlib.util.spec_from_file_location('supabase_heartbeat', path)
heartbeat_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(heartbeat_mod)


class SupabaseHeartbeatTest(unittest.TestCase):
    def test_heartbeat_issues_single_row_read_with_size_limit(self):
        opener = Mock(return_value=Response(b'[{"id":"1"}]'))
        client = SupabaseClient('https://example.supabase.co', 'sb_secret_test', opener)
        heartbeat_mod.heartbeat(client)
        request = opener.call_args.args[0]
        self.assertEqual(request.get_method(), 'GET')
        self.assertEqual(request.full_url, 'https://example.supabase.co/rest/v1/vestaboard_messages?select=id&limit=1')
        self.assertEqual(request.get_header('Apikey'), 'sb_secret_test')
        self.assertEqual(opener.call_args.kwargs, {'timeout': 3})
        opener.assert_called_once()

    def test_main_reads_env_file_and_succeeds_on_2xx(self):
        opener = Mock(return_value=Response(b'[]'))
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / 'history.env'
            env.write_text('SUPABASE_URL=https://example.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_test\n')
            client = SupabaseClient.from_environment(env, opener)
            with patch.object(heartbeat_mod.SupabaseClient, 'from_environment', return_value=client) as from_env, \
                    patch('sys.stdout', new=io.StringIO()) as stdout:
                code = heartbeat_mod.main(['--env-file', str(env)])
        self.assertEqual(code, 0)
        from_env.assert_called_once_with(env)
        self.assertIn('Supabase heartbeat ok', stdout.getvalue())
        self.assertNotIn('sb_secret_test', stdout.getvalue())

    def test_main_returns_nonzero_when_unconfigured(self):
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / 'empty.env'
            env.write_text('')
            with patch.dict('os.environ', {}, clear=True), patch('sys.stderr', new=io.StringIO()) as stderr:
                code = heartbeat_mod.main(['--env-file', str(env)])
        self.assertEqual(code, 1)
        self.assertIn('not configured', stderr.getvalue())

    def test_heartbeat_propagates_sanitized_supabase_unavailable(self):
        opener = Mock(side_effect=OSError('sb_secret_leaked'))
        client = SupabaseClient('https://example.supabase.co', 'sb_secret_leaked', opener)
        with self.assertRaises(SupabaseUnavailable) as err:
            heartbeat_mod.heartbeat(client)
        self.assertNotIn('sb_secret_leaked', str(err.exception))


if __name__ == '__main__':
    unittest.main()
